import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestDatabase } from '../../../test/db.ts';
import { competition, footballMatch, sportEvent, team } from '../../db/schema/index.ts';
import { createFootballDataClient } from '../../integrations/football-data/client.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createLimiter } from '../../integrations/http/limiter.ts';
import type { JobDefinition, JobName } from '../../jobs/registry.ts';
import { createFootballSyncJobs } from './sync.job.ts';

const matchSchema = z.looseObject({ id: z.number(), utcDate: z.string(), status: z.string() });
type Match = z.infer<typeof matchSchema>;

const readJson = async (name: string): Promise<unknown> =>
  JSON.parse(
    await readFile(
      new URL(`../../integrations/football-data/__fixtures__/${name}`, import.meta.url),
      'utf8',
    ),
  );
const readMatches = async (name: string): Promise<readonly Match[]> =>
  z.object({ matches: z.array(matchSchema) }).parse(await readJson(name)).matches;

/** Recorded La Liga matches: finished, running, timed and two without a kickoff time (Barcelona). */
const laLiga = await readMatches('matches-pd-2026.json');
/** Recorded CL matches of 2025/26: extra time, the final on penalties, Bodø/Glimt (`FK`). */
const championsLeague = await readMatches('matches-cl-2025.json');
const premierLeagueTeams = z
  .object({ teams: z.array(z.looseObject({ id: z.number(), name: z.string() })) })
  .parse(await readJson('teams-pl-2026.json')).teams;

const pick = (matches: readonly Match[], id: number): Match => {
  const found = matches.find((match) => match.id === id);
  if (found === undefined) throw new Error(`The fixture has no match ${String(id)}`);
  return found;
};

type Reply = { readonly status: number; readonly body: unknown };
const replies = new Map<string, Reply>();
const requestedUrls: string[] = [];
/** Stands in for api.football-data.org; answers every path it was not given with `404`. */
const server = createServer((request, response) => {
  const url = request.url ?? '';
  requestedUrls.push(url);
  const reply = replies.get(url.split('?')[0] ?? '') ?? { status: 404, body: {} };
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

const replyMatches = (code: string, matches: readonly Match[], status = 200) => {
  replies.set(`/v4/competitions/${code}/matches`, { status, body: { matches } });
};

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const firstSync = new Date('2026-12-20T19:30:00Z');
const secondSync = new Date('2026-12-21T04:00:00Z');
let now = firstSync;

const ignore = () => undefined;
const finishedEvents: string[] = [];
const logged: { readonly fields: object; readonly message: string }[] = [];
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
const jobs = createFootballSyncJobs({
  db,
  footballData,
  clock: () => now,
  log: {
    info: (fields, message) => logged.push({ fields, message }),
    warn: ignore,
    error: ignore,
  },
  onMatchFinished: ({ eventId }) => {
    finishedEvents.push(eventId);
    return Promise.resolve();
  },
});

const job = (name: JobName): JobDefinition => {
  const found = jobs.find((definition) => definition.name === name);
  if (found === undefined) throw new Error(`No job ${name}`);
  return found;
};

const run = async (name: JobName, at: Date) => {
  now = at;
  await job(name).handler({ jobId: 'test', data: null, signal: new AbortController().signal });
};

const syncFixtures = (at: Date) => run('football.sync-fixtures', at);

/** The stored matches in kickoff order, as the sports calendar will read them. */
const storedMatches = () =>
  db
    .select({
      id: sportEvent.id,
      externalId: sportEvent.externalId,
      competition: competition.code,
      startsAt: sportEvent.startsAt,
      isStartTimeKnown: sportEvent.isStartTimeKnown,
      endsAt: sportEvent.endsAt,
      status: sportEvent.status,
      finishedAt: sportEvent.finishedAt,
      isFollowed: sportEvent.isFollowed,
      updatedAt: sportEvent.updatedAt,
      season: footballMatch.season,
      matchday: footballMatch.matchday,
      stage: footballMatch.stage,
      homeScore: footballMatch.homeScore,
      awayScore: footballMatch.awayScore,
      scoreDuration: footballMatch.scoreDuration,
      homePenalties: footballMatch.homePenalties,
      awayPenalties: footballMatch.awayPenalties,
      isBigMatch: footballMatch.isBigMatch,
    })
    .from(sportEvent)
    .innerJoin(footballMatch, eq(footballMatch.eventId, sportEvent.id))
    .innerJoin(competition, eq(competition.id, sportEvent.competitionId))
    .orderBy(asc(sportEvent.startsAt), asc(sportEvent.externalId));

const storedMatch = async (footballDataId: number) => {
  const found = (await storedMatches()).find(
    ({ externalId }) => externalId === String(footballDataId),
  );
  if (found === undefined) throw new Error(`Match ${String(footballDataId)} is not stored`);
  return found;
};

const storedTeams = () =>
  db
    .select({
      externalId: team.externalId,
      name: team.name,
      tla: team.tla,
      isFavourite: team.isFavourite,
    })
    .from(team)
    .orderBy(asc(team.name));

const setFavourite = (footballDataId: number, isFavourite: boolean) =>
  db
    .update(team)
    .set({ isFavourite })
    .where(eq(team.externalId, String(footballDataId)));

beforeEach(async () => {
  await db.delete(sportEvent);
  await db.delete(team);
  replies.clear();
  replyMatches('PL', []);
  replyMatches('PD', laLiga);
  replyMatches('CL', championsLeague);
  requestedUrls.length = 0;
  logged.length = 0;
  finishedEvents.length = 0;
});

describe('football.sync-fixtures', () => {
  it('stores the matches of all three competitions, followed when a favourite plays', async () => {
    await syncFixtures(firstSync);

    expect(requestedUrls).toEqual(
      ['PL', 'PD', 'CL'].map(
        (code) => `/v4/competitions/${code}/matches?dateFrom=2026-12-13&dateTo=2027-02-18`,
      ),
    );
    const matches = await storedMatches();
    expect(matches).toHaveLength(laLiga.length + championsLeague.length);
    expect(
      matches.filter(({ isFollowed }) => isFollowed).map(({ externalId }) => externalId),
    ).toEqual(['564819']);
    expect(await storedMatch(564_819)).toMatchObject({
      competition: 'PD',
      startsAt: new Date('2027-01-17T00:00:00Z'),
      isStartTimeKnown: false,
      endsAt: new Date('2027-01-17T02:00:00Z'),
      status: 'scheduled',
      finishedAt: null,
      season: 2026,
      matchday: 20,
      stage: 'REGULAR_SEASON',
      homeScore: null,
      scoreDuration: null,
      isBigMatch: false,
      updatedAt: firstSync,
    });
    expect(await storedMatch(564_789)).toMatchObject({
      isStartTimeKnown: true,
      status: 'live',
      finishedAt: null,
      homeScore: 1,
      awayScore: 0,
    });
    expect(await storedTeams()).toContainEqual({
      externalId: '81',
      name: 'FC Barcelona',
      tla: 'FCB',
      isFavourite: true,
    });
    expect(logged).toEqual([
      {
        fields: { competition: 'PL', matches: 0, changedMatches: 0, postponedMatches: 0 },
        message: 'football fixtures synced',
      },
      {
        fields: { competition: 'PD', matches: 5, changedMatches: 5, postponedMatches: 0 },
        message: 'football fixtures synced',
      },
      {
        fields: { competition: 'CL', matches: 5, changedMatches: 5, postponedMatches: 0 },
        message: 'football fixtures synced',
      },
    ]);
  });

  it('stores a shootout apart from the score and a two-letter team code unpadded', async () => {
    await syncFixtures(firstSync);

    expect(await storedMatch(552_096)).toMatchObject({
      competition: 'CL',
      season: 2025,
      matchday: null,
      stage: 'FINAL',
      homeScore: 1,
      awayScore: 1,
      scoreDuration: 'PENALTY_SHOOTOUT',
      homePenalties: 4,
      awayPenalties: 3,
    });
    expect(await storedMatch(552_063)).toMatchObject({
      homeScore: 3,
      awayScore: 2,
      scoreDuration: 'EXTRA_TIME',
      homePenalties: null,
    });
    expect((await storedTeams()).find(({ externalId }) => externalId === '5721')?.tla).toBe('FK');
  });

  it('dates the end of a match finished before its first sync at most 3 hours after kickoff', async () => {
    const lateKickoff = { ...pick(laLiga, 564_787), id: 1, utcDate: '2026-12-20T17:00:00Z' };
    replyMatches('PD', [pick(laLiga, 564_787), lateKickoff]);

    await syncFixtures(firstSync);

    expect(await storedMatch(564_787)).toMatchObject({
      status: 'finished',
      finishedAt: new Date('2026-12-13T16:00:00Z'),
    });
    expect((await storedMatch(1)).finishedAt).toEqual(firstSync);
  });

  it('changes nothing when the same matches are synced again', async () => {
    await syncFixtures(firstSync);
    const before = await storedMatches();
    const teamsBefore = await storedTeams();

    await syncFixtures(secondSync);

    expect(await storedMatches()).toEqual(before);
    expect(await storedTeams()).toEqual(teamsBefore);
    expect(await db.$count(team)).toBe(teamsBefore.length);
    expect(logged.slice(3).map(({ fields }) => fields)).toEqual([
      { competition: 'PL', matches: 0, changedMatches: 0, postponedMatches: 0 },
      { competition: 'PD', matches: 5, changedMatches: 0, postponedMatches: 0 },
      { competition: 'CL', matches: 5, changedMatches: 0, postponedMatches: 0 },
    ]);
  });

  it('moves a match whose kickoff changed and keeps its event', async () => {
    await syncFixtures(firstSync);
    const before = await storedMatch(564_796);
    const unchanged = await storedMatch(564_787);

    replyMatches(
      'PD',
      laLiga.map((match) =>
        match.id === 564_796 ? { ...match, utcDate: '2026-12-21T19:00:00Z' } : match,
      ),
    );
    await syncFixtures(secondSync);

    expect(await storedMatch(564_796)).toEqual({
      ...before,
      startsAt: new Date('2026-12-21T19:00:00Z'),
      endsAt: new Date('2026-12-21T21:00:00Z'),
      updatedAt: secondSync,
    });
    expect(await storedMatch(564_787)).toEqual(unchanged);
  });

  it('stores the kickoff time once it is set', async () => {
    await syncFixtures(firstSync);

    replyMatches(
      'PD',
      laLiga.map((match) =>
        match.id === 564_819
          ? { ...match, status: 'TIMED', utcDate: '2027-01-17T20:00:00Z' }
          : match,
      ),
    );
    await syncFixtures(secondSync);

    expect(await storedMatch(564_819)).toMatchObject({
      startsAt: new Date('2027-01-17T20:00:00Z'),
      isStartTimeKnown: true,
      status: 'scheduled',
      isFollowed: true,
    });
  });

  it('finishes a match when the source does and keeps that time on later syncs', async () => {
    await syncFixtures(firstSync);
    // Matches that were already over when they were first stored are not reported.
    expect(finishedEvents).toEqual([]);
    const running = pick(laLiga, 564_789);
    const finished = {
      ...running,
      status: 'FINISHED',
      score: { duration: 'REGULAR', fullTime: { home: 2, away: 0 } },
    };

    replyMatches('PD', [finished]);
    await syncFixtures(secondSync);
    expect(await storedMatch(564_789)).toMatchObject({
      status: 'finished',
      finishedAt: secondSync,
      homeScore: 2,
    });

    replyMatches('PD', [
      { ...finished, score: { duration: 'REGULAR', fullTime: { home: 2, away: 1 } } },
    ]);
    await syncFixtures(new Date('2026-12-22T04:00:00Z'));
    expect(await storedMatch(564_789)).toMatchObject({
      status: 'finished',
      finishedAt: secondSync,
      awayScore: 1,
    });
    expect(finishedEvents).toEqual([(await storedMatch(564_789)).id]);
  });

  it('postpones a scheduled match the source no longer lists and schedules it when it is back', async () => {
    await syncFixtures(firstSync);

    replyMatches(
      'PD',
      laLiga.filter(({ id }) => id !== 564_796),
    );
    await syncFixtures(secondSync);
    expect(await storedMatch(564_796)).toMatchObject({
      status: 'postponed',
      updatedAt: secondSync,
    });
    expect(logged.at(-2)?.fields).toMatchObject({ competition: 'PD', postponedMatches: 1 });

    replyMatches('PD', laLiga);
    await syncFixtures(secondSync);
    expect((await storedMatch(564_796)).status).toBe('scheduled');
  });

  it('postpones nothing when a competition answers without matches', async () => {
    await syncFixtures(firstSync);
    const before = await storedMatches();

    replyMatches('PD', []);
    await syncFixtures(secondSync);

    expect(await storedMatches()).toEqual(before);
  });

  it('follows the stored favourites and keeps a headline match followed', async () => {
    await syncFixtures(firstSync);
    const headline = await storedMatch(564_796);
    await db
      .update(footballMatch)
      .set({ isBigMatch: true, bigMatchReason: 'round_headline' })
      .where(eq(footballMatch.eventId, headline.id));
    await db.update(sportEvent).set({ isFollowed: true }).where(eq(sportEvent.id, headline.id));
    await setFavourite(81, false);
    await setFavourite(82, true);

    await syncFixtures(secondSync);

    const followed = (await storedMatches()).filter(({ isFollowed }) => isFollowed);
    expect(followed.map(({ externalId }) => externalId)).toEqual(['564789', '564796']);
    expect(await storedMatch(564_796)).toMatchObject({ isBigMatch: true });
  });

  it('stops at a failing source and stores nothing after it', async () => {
    replyMatches('PL', [], 503);

    await expect(syncFixtures(firstSync)).rejects.toThrow(
      'Football fixtures not synced: PL: Unexpected HTTP status 503',
    );

    expect(requestedUrls).toHaveLength(1);
    expect(await db.$count(sportEvent)).toBe(0);
  });

  it('stores the other competitions when one answers with unusable data', async () => {
    replies.set('/v4/competitions/PL/matches', { status: 200, body: { matches: [{ id: 1 }] } });

    await expect(syncFixtures(firstSync)).rejects.toThrow(
      /^Football fixtures not synced: PL: Invalid response: /,
    );

    expect(requestedUrls).toHaveLength(3);
    expect(await db.$count(sportEvent)).toBe(laLiga.length + championsLeague.length);
  });
});

describe('football.sync-teams', () => {
  beforeEach(() => {
    replies.set('/v4/competitions/PL/teams', {
      status: 200,
      body: { teams: premierLeagueTeams },
    });
    replies.set('/v4/competitions/PD/teams', { status: 200, body: { teams: [] } });
    replies.set('/v4/competitions/CL/teams', { status: 200, body: { teams: [] } });
  });

  it('runs on Monday mornings before the fixtures', () => {
    expect(job('football.sync-teams').cronUtc).toBe('50 3 * * 1');
    expect(job('football.sync-fixtures').cronUtc).toBe('0 4 * * *');
  });

  it('stores the teams of the season, Liverpool as a favourite', async () => {
    await run('football.sync-teams', firstSync);

    expect(requestedUrls).toEqual([
      '/v4/competitions/PL/teams',
      '/v4/competitions/PD/teams',
      '/v4/competitions/CL/teams',
    ]);
    const teams = await storedTeams();
    expect(teams).toHaveLength(premierLeagueTeams.length);
    expect(teams.filter(({ isFavourite }) => isFavourite)).toEqual([
      { externalId: '64', name: 'Liverpool FC', tla: 'LIV', isFavourite: true },
    ]);
  });

  it('renames a known team and keeps its favourite flag', async () => {
    await run('football.sync-teams', firstSync);
    await setFavourite(64, false);

    replies.set('/v4/competitions/PL/teams', {
      status: 200,
      body: {
        teams: premierLeagueTeams.map((entry) =>
          entry.id === 64 ? { ...entry, name: 'Liverpool Football Club' } : entry,
        ),
      },
    });
    await run('football.sync-teams', secondSync);

    expect((await storedTeams()).find(({ externalId }) => externalId === '64')).toEqual({
      externalId: '64',
      name: 'Liverpool Football Club',
      tla: 'LIV',
      isFavourite: false,
    });
    expect(await db.$count(team)).toBe(premierLeagueTeams.length);
  });
});

describe('createFootballSyncJobs', () => {
  it('creates no jobs without an API token', () => {
    expect(
      createFootballSyncJobs({
        db,
        footballData: undefined,
        clock: () => now,
        log: { info: ignore, warn: ignore, error: ignore },
      }),
    ).toEqual([]);
  });
});
