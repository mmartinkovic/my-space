import { and, eq, gte, inArray, lt, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { competition, footballMatch, sportEvent, team } from '../../db/schema/index.ts';
import type { FootballFixture, FootballTeam } from '../../integrations/football-data/mapper.ts';
import type { FootballCompetition } from '../../integrations/football-data/schemas.ts';

const provider = 'football_data';

/**
 * Liverpool and Barcelona by football-data.org id (features/football.md). Read only when a team is
 * stored for the first time; from then on `team.is_favourite` decides.
 */
const initialFavouriteIds: ReadonlySet<number> = new Set([64, 81]);

export type StoredTeam = {
  readonly id: string;
  readonly isFavourite: boolean;
};

export type MatchToStore = {
  readonly fixture: FootballFixture;
  readonly homeTeam: StoredTeam;
  readonly awayTeam: StoredTeam;
  readonly endsAt: Date;
  /** Used when the match is stored for the first time; set exactly when it has finished. */
  readonly finishedAt: Date | null;
};

/** Persistence of teams and matches. Create it on a transaction, so readers never see half a sync. */
export type FootballRepository = {
  readonly findCompetitionId: (code: FootballCompetition) => Promise<string>;
  /** Stores new teams and renames known ones; returns all of them by football-data.org id. */
  readonly upsertTeams: (
    teams: readonly FootballTeam[],
  ) => Promise<ReadonlyMap<number, StoredTeam>>;
  /**
   * Stores new matches and updates known ones to what the source reports. The first run that sees a
   * known match finished sets its `finished_at` to `now`, and later runs keep it. Big-match flags
   * are left alone. Returns how many matches are new or changed.
   */
  readonly upsertMatches: (input: {
    readonly competitionId: string;
    readonly matches: readonly MatchToStore[];
    readonly now: Date;
  }) => Promise<number>;
  /**
   * Marks the scheduled matches of a period that the source no longer lists there as postponed.
   * Returns how many there were.
   */
  readonly postponeUnlisted: (input: {
    readonly competitionId: string;
    readonly startsFrom: Date;
    readonly startsBefore: Date;
    readonly listedFootballDataIds: readonly number[];
    readonly now: Date;
  }) => Promise<number>;
};

export const createFootballRepository = (db: Database | Transaction): FootballRepository => ({
  findCompetitionId: async (code) => {
    const [row] = await db
      .select({ id: competition.id })
      .from(competition)
      .where(and(eq(competition.provider, provider), eq(competition.code, code)));
    if (row === undefined) {
      throw new Error(`The football competition ${code} is not seeded`);
    }
    return row.id;
  },

  upsertTeams: async (teams) => {
    // A team plays several matches, but one upsert may touch a row only once.
    const uniqueTeams = [...new Map(teams.map((entry) => [entry.footballDataId, entry])).values()];
    if (uniqueTeams.length === 0) {
      return new Map();
    }
    await db
      .insert(team)
      .values(
        uniqueTeams.map(({ footballDataId, name, shortName, tla }) => ({
          provider,
          externalId: String(footballDataId),
          name,
          shortName,
          tla,
          isFavourite: initialFavouriteIds.has(footballDataId),
        })),
      )
      .onConflictDoUpdate({
        target: [team.provider, team.externalId],
        set: {
          name: sql`excluded.name`,
          shortName: sql`excluded.short_name`,
          tla: sql`excluded.tla`,
        },
        setWhere: sql`(${team.name}, ${team.shortName}, ${team.tla})
          IS DISTINCT FROM (excluded.name, excluded.short_name, excluded.tla)`,
      });

    // The upsert returns only changed teams, so all of them are read back.
    const rows = await db
      .select({ id: team.id, externalId: team.externalId, isFavourite: team.isFavourite })
      .from(team)
      .where(
        and(
          eq(team.provider, provider),
          inArray(
            team.externalId,
            uniqueTeams.map(({ footballDataId }) => String(footballDataId)),
          ),
        ),
      );
    return new Map(
      rows.map(({ id, externalId, isFavourite }) => [Number(externalId), { id, isFavourite }]),
    );
  },

  upsertMatches: async ({ competitionId, matches, now }) => {
    if (matches.length === 0) {
      return 0;
    }
    // A headline match stays followed although no favourite team plays in it.
    const isFollowed = sql`(excluded.is_followed OR EXISTS (
      SELECT 1 FROM ${footballMatch}
      WHERE ${footballMatch.eventId} = ${sportEvent.id} AND ${footballMatch.isBigMatch}
    ))`;
    const changedEvents = await db
      .insert(sportEvent)
      .values(
        matches.map(({ fixture, homeTeam, awayTeam, endsAt, finishedAt }) => ({
          kind: 'football_match' as const,
          sport: 'football' as const,
          competitionId,
          provider,
          externalId: String(fixture.footballDataId),
          startsAt: fixture.kickoffAt,
          isStartTimeKnown: fixture.isKickoffTimeKnown,
          endsAt,
          status: fixture.status,
          finishedAt,
          isFollowed: homeTeam.isFavourite || awayTeam.isFavourite,
          updatedAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: [sportEvent.provider, sportEvent.externalId],
        set: {
          startsAt: sql`excluded.starts_at`,
          isStartTimeKnown: sql`excluded.is_start_time_known`,
          endsAt: sql`excluded.ends_at`,
          status: sql`excluded.status`,
          // `excluded.updated_at` is `now`.
          finishedAt: sql`CASE WHEN excluded.status = 'finished'
            THEN COALESCE(${sportEvent.finishedAt}, excluded.updated_at) END`,
          isFollowed,
          updatedAt: sql`excluded.updated_at`,
        },
        setWhere: sql`(
            ${sportEvent.startsAt}, ${sportEvent.isStartTimeKnown}, ${sportEvent.endsAt},
            ${sportEvent.status}, ${sportEvent.isFollowed}
          ) IS DISTINCT FROM (
            excluded.starts_at, excluded.is_start_time_known, excluded.ends_at,
            excluded.status, ${isFollowed}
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
            matches.map(({ fixture }) => String(fixture.footballDataId)),
          ),
        ),
      );
    const eventIds = new Map(events.map(({ id, externalId }) => [externalId, id]));
    const changedMatches = await db
      .insert(footballMatch)
      .values(
        matches.map(({ fixture, homeTeam, awayTeam }) => {
          const eventId = eventIds.get(String(fixture.footballDataId));
          if (eventId === undefined) {
            throw new Error(
              `The sport_event of match ${String(fixture.footballDataId)} was not stored`,
            );
          }
          const { season, matchday, stage, score } = fixture;
          return {
            eventId,
            homeTeamId: homeTeam.id,
            awayTeamId: awayTeam.id,
            season,
            matchday,
            stage,
            homeScore: score?.home ?? null,
            awayScore: score?.away ?? null,
            scoreDuration: score?.duration ?? null,
            homePenalties: score?.penalties?.home ?? null,
            awayPenalties: score?.penalties?.away ?? null,
            isBigMatch: false,
          };
        }),
      )
      .onConflictDoUpdate({
        target: footballMatch.eventId,
        set: {
          homeTeamId: sql`excluded.home_team_id`,
          awayTeamId: sql`excluded.away_team_id`,
          season: sql`excluded.season`,
          matchday: sql`excluded.matchday`,
          stage: sql`excluded.stage`,
          homeScore: sql`excluded.home_score`,
          awayScore: sql`excluded.away_score`,
          scoreDuration: sql`excluded.score_duration`,
          homePenalties: sql`excluded.home_penalties`,
          awayPenalties: sql`excluded.away_penalties`,
        },
        setWhere: sql`(
            ${footballMatch.homeTeamId}, ${footballMatch.awayTeamId}, ${footballMatch.season},
            ${footballMatch.matchday}, ${footballMatch.stage}, ${footballMatch.homeScore},
            ${footballMatch.awayScore}, ${footballMatch.scoreDuration},
            ${footballMatch.homePenalties}, ${footballMatch.awayPenalties}
          ) IS DISTINCT FROM (
            excluded.home_team_id, excluded.away_team_id, excluded.season,
            excluded.matchday, excluded.stage, excluded.home_score,
            excluded.away_score, excluded.score_duration,
            excluded.home_penalties, excluded.away_penalties
          )`,
      })
      .returning({ id: footballMatch.eventId });
    return new Set([...changedEvents, ...changedMatches].map(({ id }) => id)).size;
  },

  postponeUnlisted: async ({
    competitionId,
    startsFrom,
    startsBefore,
    listedFootballDataIds,
    now,
  }) => {
    const postponed = await db
      .update(sportEvent)
      .set({ status: 'postponed', updatedAt: now })
      .where(
        and(
          eq(sportEvent.competitionId, competitionId),
          eq(sportEvent.status, 'scheduled'),
          gte(sportEvent.startsAt, startsFrom),
          lt(sportEvent.startsAt, startsBefore),
          notInArray(sportEvent.externalId, listedFootballDataIds.map(String)),
        ),
      )
      .returning({ id: sportEvent.id });
    return postponed.length;
  },
});
