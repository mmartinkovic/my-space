import type { Database } from '../../db/client.ts';
import type { FootballDataClient } from '../../integrations/football-data/client.ts';
import type { FootballFixture } from '../../integrations/football-data/mapper.ts';
import {
  footballCompetitions,
  type FootballCompetition,
} from '../../integrations/football-data/schemas.ts';
import {
  describeIntegrationError,
  type IntegrationResult,
} from '../../integrations/http/fetch-json.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import type { JobDefinition } from '../../jobs/registry.ts';
import { createFootballRepository } from './repository.ts';

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
/** The synced period in UTC days around today (DATA-SOURCES.md §2). */
const pastDays = 7;
const futureDays = 60;

/** A match of 90 minutes with its break, rounded up (DATA-MODEL.md `sport_event.ends_at`). */
const estimatedDurationMs = 2 * hourMs;
/** Longer than a match with extra time and a shootout, so a result is never revealed too early. */
const longestDurationMs = 3 * hourMs;

export type FootballSyncJobsOptions = {
  readonly db: Database;
  /** `undefined` without an API token. */
  readonly footballData:
    Pick<FootballDataClient, 'fetchCompetitionMatches' | 'fetchCompetitionTeams'> | undefined;
  readonly clock: () => Date;
  readonly log: JobLogger;
};

const toUtcDay = (instant: Date): string => instant.toISOString().slice(0, 10);

/**
 * The source does not report when a match ended. For one that had already finished when we first saw
 * it, this is the latest plausible time, so that old results are not hidden for another 24 hours.
 */
const estimateFinishedAt = ({ status, kickoffAt }: FootballFixture, now: Date): Date | null =>
  status === 'finished'
    ? new Date(Math.min(kickoffAt.getTime() + longestDurationMs, now.getTime()))
    : null;

const storeFixtures = ({
  db,
  competition,
  fixtures,
  startsFrom,
  startsBefore,
  now,
}: {
  readonly db: Database;
  readonly competition: FootballCompetition;
  readonly fixtures: readonly FootballFixture[];
  readonly startsFrom: Date;
  readonly startsBefore: Date;
  readonly now: Date;
}): Promise<{ readonly changedMatches: number; readonly postponedMatches: number }> =>
  db.transaction(async (tx) => {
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

    const changedMatches = await repository.upsertMatches({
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
    // An empty answer is normal between seasons and never a reason to postpone stored matches.
    const postponedMatches =
      fixtures.length === 0
        ? 0
        : await repository.postponeUnlisted({
            competitionId,
            startsFrom,
            startsBefore,
            listedFootballDataIds: fixtures.map(({ footballDataId }) => footballDataId),
            now,
          });
    return { changedMatches, postponedMatches };
  });

/**
 * Fetches and stores one competition after the other, each on its own, and fails at the end if any
 * was not fetched. Only an unusable response can concern a single competition; after any other
 * error the source itself is failing, so the rest is left to the retry.
 */
const syncCompetitions = async <Data>({
  what,
  fetch,
  store,
}: {
  readonly what: string;
  readonly fetch: (competition: FootballCompetition) => Promise<IntegrationResult<Data>>;
  readonly store: (competition: FootballCompetition, data: Data) => Promise<void>;
}): Promise<void> => {
  const failures: string[] = [];
  for (const competition of footballCompetitions) {
    const result = await fetch(competition);
    if (result.ok) {
      await store(competition, result.data);
      continue;
    }
    failures.push(`${competition}: ${describeIntegrationError(result.error)}`);
    if (result.error.kind !== 'invalid-response') {
      break;
    }
  }
  if (failures.length > 0) {
    throw new Error(`Football ${what} not synced: ${failures.join('; ')}`);
  }
};

/**
 * Copies the matches and teams of PL, PD and CL from football-data.org into the sports calendar.
 * Safe to repeat: unchanged data changes no row. Without an API token there are no jobs.
 */
export const createFootballSyncJobs = ({
  db,
  footballData,
  clock,
  log,
}: FootballSyncJobsOptions): readonly JobDefinition[] => {
  if (footballData === undefined) {
    return [];
  }
  return [
    {
      name: 'football.sync-fixtures',
      cronUtc: '0 4 * * *',
      handler: async ({ signal }) => {
        const now = clock();
        const today = Math.floor(now.getTime() / dayMs) * dayMs;
        const startsFrom = new Date(today - pastDays * dayMs);
        const lastDay = new Date(today + futureDays * dayMs);
        const startsBefore = new Date(lastDay.getTime() + dayMs);
        await syncCompetitions({
          what: 'fixtures',
          fetch: (competition) =>
            footballData.fetchCompetitionMatches({
              competition,
              from: toUtcDay(startsFrom),
              to: toUtcDay(lastDay),
              signal,
            }),
          store: async (competition, fixtures) => {
            const summary = await storeFixtures({
              db,
              competition,
              fixtures,
              startsFrom,
              startsBefore,
              now,
            });
            log.info(
              { competition, matches: fixtures.length, ...summary },
              'football fixtures synced',
            );
          },
        });
      },
    },
    {
      // Matches bring their own teams; this adds the teams of the season without a match so far.
      name: 'football.sync-teams',
      cronUtc: '50 3 * * 1',
      handler: ({ signal }) =>
        syncCompetitions({
          what: 'teams',
          fetch: (competition) => footballData.fetchCompetitionTeams({ competition, signal }),
          store: async (competition, teams) => {
            await createFootballRepository(db).upsertTeams(teams);
            log.info({ competition, teams: teams.length }, 'football teams synced');
          },
        }),
    },
  ];
};
