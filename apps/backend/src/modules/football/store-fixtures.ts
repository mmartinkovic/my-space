import type { Transaction } from '../../db/client.ts';
import type { FootballFixture } from '../../integrations/football-data/mapper.ts';
import type { FootballCompetition } from '../../integrations/football-data/schemas.ts';
import { createFootballRepository } from './repository.ts';

const hourMs = 3_600_000;
/** A match of 90 minutes with its break, rounded up (DATA-MODEL.md `sport_event.ends_at`). */
const estimatedDurationMs = 2 * hourMs;
/** Longer than a match with extra time and a shootout, so a result is never revealed too early. */
const longestDurationMs = 3 * hourMs;

/**
 * Called once a known match has finished, followed or not, in the transaction that stores its
 * result: what it writes with `tx` is saved together with the result, and if it throws, the match
 * stays unfinished until the next run. The source can take a result back, and then the match
 * finishes again.
 */
export type OnMatchFinished = (match: {
  readonly tx: Transaction;
  /** `sport_event.id`. */
  readonly eventId: string;
}) => Promise<void>;

/** The UTC calendar day of an instant, `YYYY-MM-DD`. */
export const toUtcDay = (instant: Date): string => instant.toISOString().slice(0, 10);

/**
 * The source does not report when a match ended. For one that had already finished when we first saw
 * it, this is the latest plausible time, so that old results are not hidden for another 24 hours.
 */
const estimateFinishedAt = ({ status, kickoffAt }: FootballFixture, now: Date): Date | null =>
  status === 'finished'
    ? new Date(Math.min(kickoffAt.getTime() + longestDurationMs, now.getTime()))
    : null;

/** Stores matches of one competition with their teams and reports the ones that have finished. */
export const storeFixtures = async ({
  tx,
  competition,
  fixtures,
  now,
  onMatchFinished,
}: {
  readonly tx: Transaction;
  readonly competition: FootballCompetition;
  readonly fixtures: readonly FootballFixture[];
  readonly now: Date;
  readonly onMatchFinished: OnMatchFinished | undefined;
}): Promise<{ readonly changedMatches: number; readonly finishedMatches: number }> => {
  const repository = createFootballRepository(tx);
  const competitionId = await repository.findCompetitionId(competition);
  const teams = await repository.upsertTeams(
    fixtures.flatMap(({ homeTeam, awayTeam }) => [homeTeam, awayTeam]),
  );
  const storedTeam = (footballDataId: number) => {
    const stored = teams.get(footballDataId);
    if (stored === undefined) {
      throw new Error(`Team ${String(footballDataId)} was not stored`);
    }
    return stored;
  };

  const { changedMatches, finishedEventIds } = await repository.upsertMatches({
    competitionId,
    matches: fixtures.map((fixture) => ({
      fixture,
      homeTeam: storedTeam(fixture.homeTeam.footballDataId),
      awayTeam: storedTeam(fixture.awayTeam.footballDataId),
      endsAt: new Date(fixture.kickoffAt.getTime() + estimatedDurationMs),
      finishedAt: estimateFinishedAt(fixture, now),
    })),
    now,
  });
  for (const eventId of finishedEventIds) {
    await onMatchFinished?.({ tx, eventId });
  }
  return { changedMatches, finishedMatches: finishedEventIds.length };
};
