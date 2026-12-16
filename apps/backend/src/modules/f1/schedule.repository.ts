import { and, eq, inArray, notExists, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { competition, f1Circuit, f1Session, f1Weekend, sportEvent } from '../../db/schema/index.ts';
import type {
  F1SessionType,
  ScheduledCircuit,
  ScheduledWeekend,
} from '../../integrations/jolpica/mapper.ts';

const provider = 'jolpica';

/** The source has no id for the championship itself, so `f1` is ours. */
const f1Competition = {
  sport: 'f1',
  provider,
  externalId: 'f1',
  code: 'F1',
  name: 'Formula 1',
  followed: true,
} as const;

export type StoredWeekend = {
  readonly id: string;
  readonly round: number;
  readonly jolpicaCircuitId: string;
};

/** A session of a stored weekend. `externalId` identifies it across syncs. */
export type SessionToStore = {
  readonly externalId: string;
  readonly weekendId: string;
  readonly type: F1SessionType;
  readonly startsAt: Date;
  readonly endsAt: Date;
};

/** Persistence of the race calendar. Create it on a transaction, so readers never see half a sync. */
export type F1ScheduleRepository = {
  /** Id of the F1 `competition` row, created on first use. */
  readonly ensureCompetition: () => Promise<string>;
  /** Weekends of a season in which no session has finished yet. */
  readonly findUnfinishedWeekends: (season: number) => Promise<readonly StoredWeekend[]>;
  /** Deletes weekends with their sessions, calendar events and planned notifications. */
  readonly deleteWeekends: (weekendIds: readonly string[]) => Promise<void>;
  /** Stores new circuits and updates known ones; returns their ids by Jolpica id. */
  readonly upsertCircuits: (
    circuits: readonly ScheduledCircuit[],
  ) => Promise<ReadonlyMap<string, string>>;
  /** Stores or updates one weekend, found by season and round; returns its id. */
  readonly upsertWeekend: (input: {
    readonly weekend: ScheduledWeekend;
    readonly circuitId: string;
  }) => Promise<string>;
  /**
   * Stores new sessions as followed calendar events and updates the times of known ones; a
   * cancelled session that is listed again becomes scheduled. A finished session is left alone.
   * Returns how many sessions are new or changed.
   */
  readonly upsertSessions: (input: {
    readonly competitionId: string;
    readonly sessions: readonly SessionToStore[];
    readonly now: Date;
  }) => Promise<number>;
  /**
   * Marks the unfinished sessions of a season that are not listed as cancelled. Returns how many
   * were not cancelled before.
   */
  readonly cancelUnlistedSessions: (input: {
    readonly season: number;
    readonly listedExternalIds: readonly string[];
    readonly now: Date;
  }) => Promise<number>;
};

export const createF1ScheduleRepository = (db: Database | Transaction): F1ScheduleRepository => ({
  ensureCompetition: async () => {
    await db.insert(competition).values(f1Competition).onConflictDoNothing();
    const [row] = await db
      .select({ id: competition.id })
      .from(competition)
      .where(
        and(
          eq(competition.provider, f1Competition.provider),
          eq(competition.externalId, f1Competition.externalId),
        ),
      );
    if (row === undefined) {
      throw new Error('The F1 competition could not be stored');
    }
    return row.id;
  },

  findUnfinishedWeekends: (season) =>
    db
      .select({
        id: f1Weekend.id,
        round: f1Weekend.round,
        jolpicaCircuitId: f1Circuit.jolpicaCircuitId,
      })
      .from(f1Weekend)
      .innerJoin(f1Circuit, eq(f1Circuit.id, f1Weekend.circuitId))
      .where(
        and(
          eq(f1Weekend.season, season),
          notExists(
            db
              .select({ eventId: f1Session.eventId })
              .from(f1Session)
              .innerJoin(sportEvent, eq(sportEvent.id, f1Session.eventId))
              .where(and(eq(f1Session.weekendId, f1Weekend.id), eq(sportEvent.status, 'finished'))),
          ),
        ),
      ),

  deleteWeekends: async (weekendIds) => {
    // Events first: deleting the weekend would remove only `f1_session` and leave them behind.
    await db.delete(sportEvent).where(
      inArray(
        sportEvent.id,
        db
          .select({ eventId: f1Session.eventId })
          .from(f1Session)
          .where(inArray(f1Session.weekendId, [...weekendIds])),
      ),
    );
    await db.delete(f1Weekend).where(inArray(f1Weekend.id, [...weekendIds]));
  },

  upsertCircuits: async (circuits) => {
    const rows = await db
      .insert(f1Circuit)
      .values([...circuits])
      .onConflictDoUpdate({
        target: f1Circuit.jolpicaCircuitId,
        set: {
          name: sql`excluded.name`,
          locality: sql`excluded.locality`,
          country: sql`excluded.country`,
          latitude: sql`excluded.latitude`,
          longitude: sql`excluded.longitude`,
          wikiUrl: sql`excluded.wiki_url`,
        },
      })
      .returning({ id: f1Circuit.id, jolpicaCircuitId: f1Circuit.jolpicaCircuitId });
    return new Map(rows.map(({ id, jolpicaCircuitId }) => [jolpicaCircuitId, id]));
  },

  upsertWeekend: async ({ weekend: { season, round, name, isSprint }, circuitId }) => {
    const [row] = await db
      .insert(f1Weekend)
      .values({ season, round, name, isSprint, circuitId })
      .onConflictDoUpdate({
        target: [f1Weekend.season, f1Weekend.round],
        set: { name, isSprint, circuitId },
      })
      .returning({ id: f1Weekend.id });
    if (row === undefined) {
      throw new Error('The f1_weekend upsert returned no row');
    }
    return row.id;
  },

  upsertSessions: async ({ competitionId, sessions, now }) => {
    if (sessions.length === 0) {
      return 0;
    }
    const changed = await db
      .insert(sportEvent)
      .values(
        sessions.map(({ externalId, startsAt, endsAt }) => ({
          kind: 'f1_session' as const,
          sport: 'f1' as const,
          competitionId,
          provider,
          externalId,
          startsAt,
          endsAt,
          status: 'scheduled' as const,
          isFollowed: true,
          updatedAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: [sportEvent.provider, sportEvent.externalId],
        set: {
          startsAt: sql`excluded.starts_at`,
          endsAt: sql`excluded.ends_at`,
          // A running session stays live.
          status: sql`CASE WHEN ${sportEvent.status} = 'live' THEN ${sportEvent.status} ELSE excluded.status END`,
          updatedAt: now,
        },
        setWhere: sql`${sportEvent.status} <> 'finished' AND (
          (${sportEvent.startsAt}, ${sportEvent.endsAt}) <> (excluded.starts_at, excluded.ends_at)
          OR ${sportEvent.status} IN ('cancelled', 'postponed')
        )`,
      })
      .returning({ id: sportEvent.id });

    // The upsert returns only changed events, so the ids are read back for all of them.
    const events = await db
      .select({ id: sportEvent.id, externalId: sportEvent.externalId })
      .from(sportEvent)
      .where(
        and(
          eq(sportEvent.provider, provider),
          inArray(
            sportEvent.externalId,
            sessions.map(({ externalId }) => externalId),
          ),
        ),
      );
    const eventIds = new Map(events.map(({ id, externalId }) => [externalId, id]));
    await db
      .insert(f1Session)
      .values(
        sessions.map(({ externalId, weekendId, type }) => {
          const eventId = eventIds.get(externalId);
          if (eventId === undefined) {
            throw new Error(`The sport_event of F1 session ${externalId} was not stored`);
          }
          return { eventId, weekendId, sessionType: type };
        }),
      )
      .onConflictDoNothing({ target: f1Session.eventId });
    return changed.length;
  },

  cancelUnlistedSessions: async ({ season, listedExternalIds, now }) => {
    const cancelled = await db
      .update(sportEvent)
      .set({ status: 'cancelled', updatedAt: now })
      .where(
        and(
          inArray(
            sportEvent.id,
            db
              .select({ eventId: f1Session.eventId })
              .from(f1Session)
              .innerJoin(f1Weekend, eq(f1Weekend.id, f1Session.weekendId))
              .where(eq(f1Weekend.season, season)),
          ),
          notInArray(sportEvent.status, ['finished', 'cancelled']),
          notInArray(sportEvent.externalId, [...listedExternalIds]),
        ),
      )
      .returning({ id: sportEvent.id });
    return cancelled.length;
  },
});
