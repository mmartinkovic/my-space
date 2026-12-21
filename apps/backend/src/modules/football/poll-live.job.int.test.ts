import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestDatabase } from '../../../test/db.ts';
import { competition, footballMatch, sportEvent, team } from '../../db/schema/index.ts';
import { createFootballDataClient } from '../../integrations/football-data/client.ts';
import { mapMatches, type FootballFixture } from '../../integrations/football-data/mapper.ts';
import { matchesSchema } from '../../integrations/football-data/schemas.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createLimiter } from '../../integrations/http/limiter.ts';
import { createFootballPollLiveJob } from './poll-live.job.ts';
import { storeFixtures, type OnMatchFinished } from './store-fixtures.ts';

const matchSchema = z.looseObject({ id: z.number(), utcDate: z.string(), status: z.string() });
type Match = z.infer<typeof matchSchema>;

/** The recorded matches of 2026-12-20: five of La Liga, four of the Premier League. */
const matchday = z
  .object({ matches: z.array(matchSchema) })
  .parse(
    JSON.parse(
      await readFile(
        new URL(
          '../../integrations/football-data/__fixtures__/matches-all-2026-12-20.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  ).matches;

/** Getafe – Levante, kickoff 17:30 UTC; Getafe is the favourite in these tests. */
const followedId = 564_789;
/** Alavés – Elche at the same time, without a favourite. */
const otherId = 564_790;
const kickoffAt = new Date('2026-12-20T17:30:00Z');

const goals = (home: number | null, away: number | null) => ({
  score: { duration: 'REGULAR', fullTime: { home, away } },
});
const timed = { status: 'TIMED', ...goals(null, null) };
const inPlay = { status: 'IN_PLAY', ...goals(1, 0) };
const finished = { status: 'FINISHED', ...goals(2, 0) };

/** The recorded matchday with other facts for the two matches of these tests. */
const matchdayWith = (followed: object, other: object = timed): readonly Match[] =>
  matchday.map((match) => {
    if (match.id === followedId) return { ...match, ...followed };
    return match.id === otherId ? { ...match, ...other } : match;
  });

let reply: { readonly status: number; readonly body: unknown } = { status: 200, body: {} };
const requestedUrls: string[] = [];
/** Stands in for api.football-data.org. */
const server = createServer((request, response) => {
  requestedUrls.push(request.url ?? '');
  response.writeHead(reply.status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(reply.body));
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('fake football-data.org has no TCP address');
}

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const ignore = () => undefined;
const logged: object[] = [];
const finishedEvents: string[] = [];
const recordFinished: OnMatchFinished = ({ eventId }) => {
  finishedEvents.push(eventId);
  return Promise.resolve();
};

let now = kickoffAt;
const footballData = createFootballDataClient({
  fetchJson: createFetchJson({
    status: { recordSuccess: () => Promise.resolve(), recordFailure: () => Promise.resolve() },
    log: { info: ignore, warn: ignore, error: ignore },
    clock: () => now,
  }),
  limiter: createLimiter([{ burst: 100, intervalMs: 1 }]),
  token: 'test-token',
  baseUrl: new URL(`http://127.0.0.1:${String(address.port)}/v4/`),
});
const createJob = (onMatchFinished: OnMatchFinished = recordFinished) =>
  createFootballPollLiveJob({
    db,
    footballData,
    clock: () => now,
    log: { info: (fields) => logged.push(fields), warn: ignore, error: ignore },
    onMatchFinished,
  });
let job = createJob();

const tick = async (at: string) => {
  now = new Date(at);
  await job.handler({ jobId: 'test', data: null, signal: new AbortController().signal });
};
const poll = async (at: string, matches: readonly Match[]) => {
  reply = { status: 200, body: { matches } };
  await tick(at);
};

const toFixtures = (matches: readonly Match[]): readonly FootballFixture[] =>
  mapMatches(matchesSchema.parse({ matches })).filter((match) => match.competition === 'PD');
const store = (matches: readonly Match[], at: Date) =>
  db.transaction((tx) =>
    storeFixtures({
      tx,
      competition: 'PD',
      fixtures: toFixtures(matches),
      now: at,
      onMatchFinished: recordFinished,
    }),
  );

const storedMatch = async (footballDataId: number) => {
  const [found] = await db
    .select({
      id: sportEvent.id,
      status: sportEvent.status,
      finishedAt: sportEvent.finishedAt,
      homeScore: footballMatch.homeScore,
      awayScore: footballMatch.awayScore,
    })
    .from(sportEvent)
    .innerJoin(footballMatch, eq(footballMatch.eventId, sportEvent.id))
    .where(eq(sportEvent.externalId, String(footballDataId)));
  if (found === undefined) throw new Error(`Match ${String(footballDataId)} is not stored`);
  return found;
};

const changeFollowed = (values: Partial<typeof sportEvent.$inferInsert>) =>
  db
    .update(sportEvent)
    .set(values)
    .where(eq(sportEvent.externalId, String(followedId)));

/** The state after the daily sync: both matches are scheduled and Getafe's is followed. */
beforeEach(async () => {
  await db.delete(sportEvent);
  await db.delete(team);
  await db.insert(team).values({
    provider: 'football_data',
    externalId: '82',
    name: 'Getafe CF',
    shortName: 'Getafe',
    tla: 'GET',
    isFavourite: true,
  });
  await store(
    matchdayWith(timed).filter(({ id }) => id === followedId || id === otherId),
    new Date('2026-12-20T04:00:00Z'),
  );
  requestedUrls.length = 0;
  logged.length = 0;
  finishedEvents.length = 0;
  job = createJob();
});

describe('football.poll-live', () => {
  it('ticks every 5 minutes and leaves a failed run to the next tick', () => {
    expect(job).toMatchObject({
      name: 'football.poll-live',
      cronUtc: '*/5 * * * *',
      queue: { retryLimit: 0, expireInSeconds: 300 },
    });
  });

  it('follows a match from kickoff to its result and reports the end once', async () => {
    const { id } = await storedMatch(followedId);

    await poll('2026-12-20T17:30:01Z', matchdayWith(timed));
    expect(await storedMatch(followedId)).toMatchObject({ status: 'scheduled', homeScore: null });

    await poll('2026-12-20T17:35:01Z', matchdayWith(inPlay));
    expect(await storedMatch(followedId)).toEqual({
      id,
      status: 'live',
      finishedAt: null,
      homeScore: 1,
      awayScore: 0,
    });
    expect(finishedEvents).toEqual([]);

    await poll('2026-12-20T19:25:01Z', matchdayWith(finished));
    expect(await storedMatch(followedId)).toEqual({
      id,
      status: 'finished',
      finishedAt: new Date('2026-12-20T19:25:01Z'),
      homeScore: 2,
      awayScore: 0,
    });
    expect(finishedEvents).toEqual([id]);
    expect(logged.at(-1)).toEqual({
      competition: 'PD',
      matches: 5,
      changedMatches: 1,
      finishedMatches: 1,
    });

    await poll('2026-12-20T19:30:01Z', matchdayWith(finished));
    expect(requestedUrls).toHaveLength(3);
    expect(finishedEvents).toEqual([id]);
  });

  it('treats an awarded match as finished', async () => {
    await poll('2026-12-20T18:00:00Z', matchdayWith({ ...finished, status: 'AWARDED' }));

    expect(await storedMatch(followedId)).toMatchObject({
      status: 'finished',
      finishedAt: new Date('2026-12-20T18:00:00Z'),
    });
    expect(finishedEvents).toHaveLength(1);
  });

  it('stores all matches of the answer, but reports only known ones as finished', async () => {
    await poll('2026-12-20T19:25:00Z', matchdayWith(inPlay, finished));

    expect(requestedUrls).toEqual([
      '/v4/matches?competitions=PL%2CPD%2CCL&dateFrom=2026-12-20&dateTo=2026-12-21',
    ]);
    const stored = await db
      .select({ code: competition.code, status: sportEvent.status })
      .from(sportEvent)
      .innerJoin(competition, eq(competition.id, sportEvent.competitionId))
      .orderBy(asc(competition.code));
    expect(stored.map(({ code }) => code)).toEqual([
      ...Array<string>(5).fill('PD'),
      ...Array<string>(4).fill('PL'),
    ]);
    // The recorded matches from before that evening are new here and already finished.
    expect(stored.filter(({ status }) => status === 'finished')).toHaveLength(7);
    expect(finishedEvents).toEqual([(await storedMatch(otherId)).id]);
  });

  it.each([
    ['before kickoff', '2026-12-20T17:25:00Z', {}],
    ['more than 8 hours after kickoff', '2026-12-21T01:35:00Z', {}],
    ['when the running match is not followed', '2026-12-20T18:00:00Z', { isFollowed: false }],
    ['when the match is postponed', '2026-12-20T18:00:00Z', { status: 'postponed' as const }],
    ['when only the day is known', '2026-12-20T18:00:00Z', { isStartTimeKnown: false }],
  ])('sends no request %s', async (_case, at, values) => {
    await changeFollowed({ isFollowed: true, ...values });

    await tick(at);

    expect(requestedUrls).toEqual([]);
  });

  it('polls every 15 minutes from 3 hours after kickoff', async () => {
    for (const time of ['20:30', '20:35', '20:40', '20:45', '20:50']) {
      await poll(`2026-12-20T${time}:00Z`, matchdayWith(inPlay));
    }

    expect(requestedUrls).toHaveLength(2);
  });

  it('asks from the day of the kickoff after midnight UTC', async () => {
    await poll('2026-12-21T00:30:00Z', matchdayWith(inPlay));

    expect(requestedUrls).toEqual([
      '/v4/matches?competitions=PL%2CPD%2CCL&dateFrom=2026-12-20&dateTo=2026-12-22',
    ]);
  });

  it('fails when the source does and polls again on the next tick', async () => {
    reply = { status: 503, body: {} };
    await expect(tick('2026-12-20T21:00:00Z')).rejects.toThrow(
      'Live matches not polled: Unexpected HTTP status 503',
    );
    expect(await storedMatch(followedId)).toMatchObject({ status: 'scheduled' });

    // In the same 15-minute slot as the failed run.
    await poll('2026-12-20T21:05:00Z', matchdayWith(finished));
    expect(await storedMatch(followedId)).toMatchObject({ status: 'finished' });
  });

  it('keeps a match unfinished when its end could not be handled, and reports it again', async () => {
    job = createJob(() => Promise.reject(new Error('planner failed')));
    await expect(poll('2026-12-20T19:25:00Z', matchdayWith(finished))).rejects.toThrow(
      'planner failed',
    );
    expect(await storedMatch(followedId)).toMatchObject({ status: 'scheduled', finishedAt: null });

    job = createJob();
    await poll('2026-12-20T19:30:00Z', matchdayWith(finished));
    expect(finishedEvents).toEqual([(await storedMatch(followedId)).id]);
  });
});

describe('storeFixtures', () => {
  it('reports the end of a match once when two runs store it at the same time', async () => {
    const at = new Date('2026-12-20T19:25:00Z');

    const summaries = await Promise.all([
      store(matchdayWith(finished), at),
      store(matchdayWith(finished), at),
    ]);

    expect(summaries.map(({ finishedMatches }) => finishedMatches).sort()).toEqual([0, 1]);
    expect(finishedEvents).toEqual([(await storedMatch(followedId)).id]);
  });
});
