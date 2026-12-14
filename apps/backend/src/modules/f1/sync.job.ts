import type { Database } from '../../db/client.ts';
import { describeIntegrationError } from '../../integrations/http/fetch-json.ts';
import type { JolpicaClient } from '../../integrations/jolpica/client.ts';
import type { F1SessionType, ScheduledWeekend } from '../../integrations/jolpica/mapper.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import type { JobDefinition } from '../../jobs/registry.ts';
import { createF1ScheduleRepository, type StoredWeekend } from './schedule.repository.ts';

export type F1ScheduleSyncJobOptions = {
  readonly db: Database;
  readonly jolpica: Pick<JolpicaClient, 'fetchSeasonSchedule'>;
  readonly clock: () => Date;
  readonly log: JobLogger;
};

type SyncSummary = {
  /** New sessions and sessions whose time or status changed. */
  readonly changedSessions: number;
  readonly cancelledSessions: number;
  readonly removedWeekends: number;
};

/** Jolpica has no session ids; it identifies a race weekend by season and round. */
const sessionExternalId = (
  { season, round }: Pick<ScheduledWeekend, 'season' | 'round'>,
  type: F1SessionType,
): string => `${String(season)}/${String(round)}/${type}`;

/**
 * Jolpica drops a cancelled Grand Prix and renumbers the rounds after it, so a round can turn into
 * another race weekend. Such a stored weekend is replaced, not updated: its sessions would
 * otherwise become sessions of a different Grand Prix.
 */
const isListed = (stored: StoredWeekend, circuitByRound: ReadonlyMap<number, string>): boolean =>
  circuitByRound.get(stored.round) === stored.jolpicaCircuitId;

const storeSchedule = ({
  db,
  season,
  weekends,
  now,
}: {
  readonly db: Database;
  readonly season: number;
  readonly weekends: readonly ScheduledWeekend[];
  readonly now: Date;
}): Promise<SyncSummary> =>
  db.transaction(async (tx) => {
    const repository = createF1ScheduleRepository(tx);

    const circuitByRound = new Map(
      weekends.map(({ round, circuit }) => [round, circuit.jolpicaCircuitId]),
    );
    const removedWeekends = (await repository.findUnfinishedWeekends(season)).filter(
      (stored) => !isListed(stored, circuitByRound),
    );
    await repository.deleteWeekends(removedWeekends.map(({ id }) => id));

    // A circuit can host two rounds of a season (2020), but one upsert may touch a row only once.
    const circuits = new Map(weekends.map(({ circuit }) => [circuit.jolpicaCircuitId, circuit]));
    const circuitIds = await repository.upsertCircuits([...circuits.values()]);

    const sessions = [];
    for (const weekend of weekends) {
      const circuitId = circuitIds.get(weekend.circuit.jolpicaCircuitId);
      if (circuitId === undefined) {
        throw new Error(`Circuit ${weekend.circuit.jolpicaCircuitId} was not stored`);
      }
      const weekendId = await repository.upsertWeekend({ weekend, circuitId });
      for (const { type, startsAt, endsAt } of weekend.sessions) {
        const externalId = sessionExternalId(weekend, type);
        sessions.push({ externalId, weekendId, type, startsAt, endsAt });
      }
    }

    const changedSessions = await repository.upsertSessions({
      competitionId: await repository.ensureCompetition(),
      sessions,
      now,
    });
    const cancelledSessions = await repository.cancelUnlistedSessions({
      season,
      listedExternalIds: sessions.map(({ externalId }) => externalId),
      now,
    });
    return { changedSessions, cancelledSessions, removedWeekends: removedWeekends.length };
  });

/**
 * Copies the race calendar of the current season (UTC year) from Jolpica into the sports calendar.
 * Safe to repeat: an unchanged calendar changes no session.
 */
export const createF1ScheduleSyncJob = ({
  db,
  jolpica,
  clock,
  log,
}: F1ScheduleSyncJobOptions): JobDefinition => ({
  name: 'f1.sync-schedule',
  cronUtc: '20 4 * * *',
  handler: async ({ signal }) => {
    const now = clock();
    const season = now.getUTCFullYear();
    const schedule = await jolpica.fetchSeasonSchedule({ season, signal });
    if (!schedule.ok) {
      throw new Error(`F1 schedule not synced: ${describeIntegrationError(schedule.error)}`);
    }
    if (schedule.data.length === 0) {
      // Never a reason to cancel a stored season: the source answers this before it has a calendar.
      log.warn({ season }, 'F1 calendar is not published, nothing synced');
      return;
    }
    const summary = await storeSchedule({ db, season, weekends: schedule.data, now });
    log.info({ season, weekends: schedule.data.length, ...summary }, 'F1 schedule synced');
  },
});
