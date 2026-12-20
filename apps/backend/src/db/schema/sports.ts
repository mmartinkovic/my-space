import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { instant, primaryId } from './columns.ts';
import { bigMatchReasonEnum, eventKindEnum, eventStatusEnum, sportEnum } from './enums.ts';

/**
 * A league or cup we know about. `provider` names the source (a `data_source` value, e.g.
 * `football_data`), `external_id` is the source's own id. Seeded with PL, PD and CL.
 */
export const competition = pgTable(
  'competition',
  {
    id: primaryId(),
    sport: sportEnum().notNull(),
    provider: text().notNull(),
    externalId: text().notNull(),
    /** Short code, e.g. `PL`, `PD`, `CL`, `F1`. */
    code: text().notNull().unique('competition_code_unique'),
    name: text().notNull(),
    followed: boolean().notNull(),
  },
  (table) => [
    unique('competition_provider_external_id_unique').on(table.provider, table.externalId),
  ],
);

/** A football team as the provider reports it, plus the owner's favourite and "top teams" flags. */
export const team = pgTable(
  'team',
  {
    id: primaryId(),
    provider: text().notNull(),
    externalId: text().notNull(),
    name: text().notNull(),
    shortName: text().notNull(),
    /** Not always three letters (Bodø/Glimt is `FK`), and `char` would pad it. */
    tla: varchar({ length: 3 }).notNull(),
    isFavourite: boolean().notNull().default(false),
    /** On the configurable "top teams" list. */
    isTopListed: boolean().notNull().default(false),
  },
  (table) => [unique('team_provider_external_id_unique').on(table.provider, table.externalId)],
);

/**
 * One entry of the unified sports calendar (a football match or an F1 session); the sport-specific
 * details live in a 1:1 subtype table. `ends_at` is an estimate until the event has finished.
 */
export const sportEvent = pgTable(
  'sport_event',
  {
    id: primaryId(),
    kind: eventKindEnum().notNull(),
    sport: sportEnum().notNull(),
    competitionId: uuid()
      .notNull()
      .references(() => competition.id, { onDelete: 'restrict' }),
    provider: text().notNull(),
    externalId: text().notNull(),
    startsAt: instant().notNull(),
    /** `false` = only the day is set: `starts_at` is then midnight UTC, not a time to show or act on. */
    isStartTimeKnown: boolean().notNull().default(true),
    endsAt: instant().notNull(),
    status: eventStatusEnum().notNull(),
    /** Set exactly when `status` is `finished`; the 24 h spoiler auto-reveal counts from it. */
    finishedAt: instant(),
    /** Favourite team, PL headline match or any F1 session: notifications and spoiler protection. */
    isFollowed: boolean().notNull(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (table) => [
    unique('sport_event_provider_external_id_unique').on(table.provider, table.externalId),
    check(
      'sport_event_kind_check',
      sql`(${table.kind} = 'football_match') = (${table.sport} = 'football')`,
    ),
    check('sport_event_ends_at_check', sql`${table.endsAt} > ${table.startsAt}`),
    check(
      'sport_event_finished_at_check',
      sql`(${table.status} = 'finished') = (${table.finishedAt} IS NOT NULL)`,
    ),
    index('sport_event_starts_at_idx').on(table.startsAt),
    index('sport_event_sport_starts_at_idx').on(table.sport, table.startsAt),
    index('sport_event_followed_starts_at_idx')
      .on(table.startsAt)
      .where(sql`${table.isFollowed}`),
    index('sport_event_competition_id_idx').on(table.competitionId),
  ],
);

/** Football details of a `sport_event` (1:1). Scores are NULL until the match has a score. */
export const footballMatch = pgTable(
  'football_match',
  {
    eventId: uuid()
      .primaryKey()
      .references(() => sportEvent.id, { onDelete: 'cascade' }),
    homeTeamId: uuid()
      .notNull()
      .references(() => team.id, { onDelete: 'restrict' }),
    awayTeamId: uuid()
      .notNull()
      .references(() => team.id, { onDelete: 'restrict' }),
    /** Start year of the season, e.g. 2026 for 2026/27. */
    season: smallint().notNull(),
    /** NULL for knockout stages. */
    matchday: smallint(),
    stage: text().notNull(),
    /** NULL = no score yet (set together with `away_score`). */
    homeScore: smallint(),
    awayScore: smallint(),
    /** Provider's `score.duration`; NULL = no score yet. */
    scoreDuration: text(),
    /** Goals of the penalty shootout, not part of the score; NULL = no shootout (both or neither). */
    homePenalties: smallint(),
    awayPenalties: smallint(),
    isBigMatch: boolean().notNull(),
    /** Set exactly when `is_big_match`. */
    bigMatchReason: bigMatchReasonEnum(),
  },
  (table) => [
    check('football_match_teams_check', sql`${table.homeTeamId} <> ${table.awayTeamId}`),
    check(
      'football_match_score_check',
      sql`(${table.homeScore} IS NULL) = (${table.awayScore} IS NULL) AND ${table.homeScore} >= 0 AND ${table.awayScore} >= 0`,
    ),
    check(
      'football_match_score_duration_check',
      sql`${table.scoreDuration} IN ('REGULAR', 'EXTRA_TIME', 'PENALTY_SHOOTOUT')`,
    ),
    check(
      'football_match_penalties_check',
      sql`(${table.homePenalties} IS NULL) = (${table.awayPenalties} IS NULL) AND ${table.homePenalties} >= 0 AND ${table.awayPenalties} >= 0`,
    ),
    check(
      'football_match_penalties_duration_check',
      sql`${table.homePenalties} IS NULL OR ${table.scoreDuration} IS NOT DISTINCT FROM 'PENALTY_SHOOTOUT'`,
    ),
    check(
      'football_match_big_match_check',
      sql`${table.isBigMatch} = (${table.bigMatchReason} IS NOT NULL)`,
    ),
    check(
      'football_match_headline_matchday_check',
      sql`${table.bigMatchReason} <> 'round_headline' OR ${table.matchday} IS NOT NULL`,
    ),
    index('football_match_home_team_id_idx').on(table.homeTeamId),
    index('football_match_away_team_id_idx').on(table.awayTeamId),
    uniqueIndex('football_match_round_headline_unique')
      .on(table.season, table.matchday)
      .where(sql`${table.bigMatchReason} = 'round_headline'`),
  ],
);

/** Spoiler mode per sport; seeded with one row per sport, all enabled. */
export const spoilerSetting = pgTable('spoiler_setting', {
  sport: sportEnum().primaryKey(),
  enabled: boolean().notNull(),
});

/** An event the owner marked as watched. The row is the mark: "unwatch" deletes it. */
export const eventWatch = pgTable('event_watch', {
  eventId: uuid()
    .primaryKey()
    .references(() => sportEvent.id, { onDelete: 'cascade' }),
  watchedAt: instant().notNull(),
});
