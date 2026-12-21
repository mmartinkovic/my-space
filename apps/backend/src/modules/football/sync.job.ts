import type { Database } from '../../db/client.ts';
import type { FootballDataClient } from '../../integrations/football-data/client.ts';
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
import { storeFixtures, toUtcDay, type OnMatchFinished } from './store-fixtures.ts';

const dayMs = 86_400_000;
/** The synced period in UTC days around today (DATA-SOURCES.md §2). */
const pastDays = 7;
const futureDays = 60;

export type FootballSyncJobsOptions = {
  readonly db: Database;
  /** `undefined` without an API token. */
  readonly footballData:
    Pick<FootballDataClient, 'fetchCompetitionMatches' | 'fetchCompetitionTeams'> | undefined;
  readonly clock: () => Date;
  readonly log: JobLogger;
  /** A match can also be seen finishing here, e.g. when the backend was down after full time. */
  readonly onMatchFinished?: OnMatchFinished;
};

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
  onMatchFinished,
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
            const summary = await db.transaction(async (tx) => {
              const { changedMatches } = await storeFixtures({
                tx,
                competition,
                fixtures,
                now,
                onMatchFinished,
              });
              // An empty answer is normal between seasons, never a reason to postpone matches.
              if (fixtures.length === 0) {
                return { changedMatches, postponedMatches: 0 };
              }
              const repository = createFootballRepository(tx);
              const postponedMatches = await repository.postponeUnlisted({
                competitionId: await repository.findCompetitionId(competition),
                startsFrom,
                startsBefore,
                listedFootballDataIds: fixtures.map(({ footballDataId }) => footballDataId),
                now,
              });
              return { changedMatches, postponedMatches };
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
