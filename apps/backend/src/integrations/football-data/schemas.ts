import { z } from 'zod';

/** The competitions we follow, by football-data.org code (DATA-SOURCES.md §2). */
export const footballCompetitions = ['PL', 'PD', 'CL'] as const;

export type FootballCompetition = (typeof footballCompetitions)[number];

const id = z.number().int().positive();

const teamSchema = z.object({
  id,
  name: z.string().min(1),
  shortName: z.string().min(1),
  // Not always three letters: Bodø/Glimt is `FK`.
  tla: z.string().min(1).max(3),
});

export type FootballDataTeam = z.output<typeof teamSchema>;

/** A side of a match; `null` while it is not known yet, e.g. a final before the semi-finals. */
const sideSchema = z.union([teamSchema, z.object({ id: z.null() }).transform(() => null)]);

const goalCount = z.number().int().nonnegative().nullable();

/** Both numbers are `null` until there is a score. */
const goalsSchema = z
  .object({ home: goalCount, away: goalCount })
  .transform(({ home, away }) => (home === null || away === null ? null : { home, away }));

const scoreSchema = z.object({
  duration: z.enum(['REGULAR', 'EXTRA_TIME', 'PENALTY_SHOOTOUT']),
  /** The running and final score. After a shootout it includes the shootout goals. */
  fullTime: goalsSchema,
  /** The goals of the first 90 minutes; sent only for matches that went beyond them. */
  regularTime: goalsSchema.optional(),
  /** Only the goals of the extra time itself. */
  extraTime: goalsSchema.optional(),
  /** Only the goals of the shootout itself. */
  penalties: goalsSchema.optional(),
});

export type FootballDataScore = z.output<typeof scoreSchema>;

const matchSchema = z.object({
  id,
  utcDate: z.iso.datetime(),
  status: z.enum([
    'SCHEDULED',
    'TIMED',
    'IN_PLAY',
    'PAUSED',
    'EXTRA_TIME',
    'PENALTY_SHOOTOUT',
    'FINISHED',
    'SUSPENDED',
    'POSTPONED',
    'CANCELLED',
    'AWARDED',
  ]),
  stage: z.string().min(1),
  matchday: z.number().int().positive().nullable(),
  competition: z.object({ code: z.enum(footballCompetitions) }),
  season: z.object({ startDate: z.iso.date() }),
  homeTeam: sideSchema,
  awayTeam: sideSchema,
  score: scoreSchema,
});

export type FootballDataMatch = z.output<typeof matchSchema>;

/** `GET /competitions/{code}/matches` and `GET /matches` (DATA-SOURCES.md §2). */
export const matchesSchema = z.object({ matches: z.array(matchSchema) });

export type FootballDataMatches = z.output<typeof matchesSchema>;

/** `GET /competitions/{code}/teams` (DATA-SOURCES.md §2). */
export const teamsSchema = z.object({ teams: z.array(teamSchema) });

export type FootballDataTeams = z.output<typeof teamsSchema>;
