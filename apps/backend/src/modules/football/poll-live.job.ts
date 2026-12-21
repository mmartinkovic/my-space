import { isMatchdayPollDue, matchdayPollingCadence } from '@projectu/core-domain';
import type { Database } from '../../db/client.ts';
import type { FootballDataClient } from '../../integrations/football-data/client.ts';
import { footballCompetitions } from '../../integrations/football-data/schemas.ts';
import { describeIntegrationError } from '../../integrations/http/fetch-json.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import type { JobDefinition } from '../../jobs/registry.ts';
import { createFootballRepository } from './repository.ts';
import { storeFixtures, toUtcDay, type OnMatchFinished } from './store-fixtures.ts';

/** Ends a hanging run when the next tick is due. */
const pollExpireInSeconds = 5 * 60;

export type FootballPollLiveJobOptions = {
  readonly db: Database;
  readonly footballData: Pick<FootballDataClient, 'fetchAllMatches'>;
  readonly clock: () => Date;
  readonly log: JobLogger;
  readonly onMatchFinished?: OnMatchFinished;
};

/**
 * Follows the running matches: ticks every 5 minutes, but asks football-data.org only while a
 * followed match is in its polling window. One request brings all matches of PL, PD and CL of the
 * day, so the others are stored too. A failed run is not retried: the next tick polls again.
 */
export const createFootballPollLiveJob = ({
  db,
  footballData,
  clock,
  log,
  onMatchFinished,
}: FootballPollLiveJobOptions): JobDefinition => {
  // Kept in memory: a restart costs at most one extra request.
  let lastPolledAt: Date | null = null;

  return {
    name: 'football.poll-live',
    cronUtc: '*/5 * * * *',
    queue: { retryLimit: 0, expireInSeconds: pollExpireInSeconds },
    handler: async ({ signal }) => {
      const now = clock();
      const running = await createFootballRepository(db).findRunningFollowedMatches(now);
      const polled = running.filter(
        (match) => matchdayPollingCadence({ now, matches: [match] }).kind === 'poll',
      );
      if (!isMatchdayPollDue({ now, matches: polled, lastPolledAt })) {
        return;
      }

      // An evening match is still polled after midnight UTC, so its day may be yesterday.
      const firstKickoff = Math.min(...polled.map(({ kickoffAt }) => kickoffAt.getTime()));
      const result = await footballData.fetchAllMatches({
        from: toUtcDay(new Date(firstKickoff)),
        to: toUtcDay(now),
        signal,
      });
      if (!result.ok) {
        throw new Error(`Live matches not polled: ${describeIntegrationError(result.error)}`);
      }

      for (const competition of footballCompetitions) {
        const fixtures = result.data.filter((fixture) => fixture.competition === competition);
        if (fixtures.length === 0) {
          continue;
        }
        const summary = await db.transaction((tx) =>
          storeFixtures({ tx, competition, fixtures, now, onMatchFinished }),
        );
        log.info({ competition, matches: fixtures.length, ...summary }, 'live matches polled');
      }
      // Only now, so that the next tick makes up for a failed run.
      lastPolledAt = now;
    },
  };
};
