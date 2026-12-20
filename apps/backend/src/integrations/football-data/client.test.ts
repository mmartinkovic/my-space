import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createFetchJson } from '../http/fetch-json.ts';
import { createLimiter } from '../http/limiter.ts';
import { createFootballDataClient } from './client.ts';

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

const loadFixture = (name: string) => readFile(new URL(`./__fixtures__/${name}`, import.meta.url));
const allMatches = await loadFixture('matches-all-2026-12-20.json');
const laLigaMatches = await loadFixture('matches-pd-2026.json');
const premierLeagueTeams = await loadFixture('teams-pl-2026.json');

const token = 'secret-token';

const reply =
  (status: number, body: string | Buffer, headers: Record<string, string> = {}): Handler =>
  (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json', ...headers });
    response.end(body);
  };

let handler = reply(200, allMatches);
const requests: IncomingMessage[] = [];
const server = createServer((request, response) => {
  requests.push(request);
  handler(request, response);
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('fake football-data.org has no TCP address');
}
const baseUrl = new URL(`http://127.0.0.1:${String(address.port)}/v4/`);

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const recorded: string[] = [];
const ignore = () => undefined;
const fetchJson = createFetchJson({
  status: {
    recordSuccess: (source) => {
      recorded.push(`${source}: ok`);
      return Promise.resolve();
    },
    recordFailure: (source, error) => {
      recorded.push(`${source}: ${error}`);
      return Promise.resolve();
    },
  },
  log: { info: ignore, warn: ignore, error: ignore },
  clock: () => new Date('2026-12-20T19:30:00Z'),
});

// A new limiter for every test: a pause must not reach the next one.
const createClient = () =>
  createFootballDataClient({
    fetchJson,
    limiter: createLimiter([{ burst: 10, intervalMs: 1 }]),
    token,
    baseUrl,
  });

const requestLines = () => requests.map(({ method, url }) => `${String(method)} ${String(url)}`);

beforeEach(() => {
  handler = reply(200, allMatches);
  requests.length = 0;
  recorded.length = 0;
});

describe('fetchCompetitionMatches', () => {
  it('requests the days of one competition with the token and maps the matches', async () => {
    handler = reply(200, laLigaMatches);

    const result = await createClient().fetchCompetitionMatches({
      competition: 'PD',
      from: '2026-12-13',
      to: '2027-02-18',
    });

    expect(requestLines()).toEqual([
      'GET /v4/competitions/PD/matches?dateFrom=2026-12-13&dateTo=2027-02-18',
    ]);
    expect(requests[0]?.headers).toMatchObject({
      'x-auth-token': token,
      'user-agent': 'projectu-dashboard',
    });
    expect(recorded).toEqual(['football_data: ok']);
    expect(result.ok && result.data.length).toBe(5);
  });

  it('returns a source failure for a competition outside the plan', async () => {
    handler = reply(403, '{"message":"The resource is restricted.","errorCode":403}');

    expect(
      await createClient().fetchCompetitionMatches({
        competition: 'PL',
        from: '2026-12-20',
        to: '2026-12-20',
      }),
    ).toMatchObject({ ok: false, error: { kind: 'http-status', status: 403 } });
  });

  it('returns a source failure for an unexpected response', async () => {
    handler = reply(200, '{"matches":[{"id":1}]}');

    const result = await createClient().fetchCompetitionMatches({
      competition: 'PL',
      from: '2026-12-20',
      to: '2026-12-20',
    });

    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid-response' } });
    expect(recorded[0]).toMatch(/^football_data: Invalid response: /);
  });
});

describe('fetchAllMatches', () => {
  it.each([
    { from: '2026-12-20', to: '2026-12-20', dateTo: '2026-12-21' },
    { from: '2026-12-22', to: '2026-12-31', dateTo: '2027-01-01' },
  ])('asks for the day after $to, which the source leaves out', async ({ from, to, dateTo }) => {
    const result = await createClient().fetchAllMatches({ from, to });

    expect(requestLines()).toEqual([
      `GET /v4/matches?competitions=PL%2CPD%2CCL&dateFrom=${from}&dateTo=${dateTo}`,
    ]);
    expect(result.ok && result.data.length).toBe(9);
  });

  it('refuses more than 10 days without a request', async () => {
    await expect(
      createClient().fetchAllMatches({ from: '2026-12-20', to: '2026-12-30' }),
    ).rejects.toThrow(RangeError);
    expect(requests).toEqual([]);
  });
});

it.each([
  { from: '2026-12-21', to: '2026-12-20' },
  { from: '20.12.2026', to: '2026-12-20' },
  { from: '2026-12-20', to: '2026-02-30' },
])('refuses the days $from to $to without a request', async (range) => {
  const client = createClient();

  await expect(client.fetchCompetitionMatches({ competition: 'PL', ...range })).rejects.toThrow(
    RangeError,
  );
  await expect(client.fetchAllMatches(range)).rejects.toThrow(RangeError);
  expect(requests).toEqual([]);
});

describe('fetchCompetitionTeams', () => {
  it('requests the teams of the current season and maps them', async () => {
    handler = reply(200, premierLeagueTeams);

    const result = await createClient().fetchCompetitionTeams({ competition: 'PL' });

    expect(requestLines()).toEqual(['GET /v4/competitions/PL/teams']);
    expect(result.ok && result.data.length).toBe(20);
  });
});

describe('quota', () => {
  const today = { from: '2026-12-20', to: '2026-12-20' };

  it.each([
    { remaining: '2', sent: 2 },
    { remaining: '1', sent: 1 },
    { remaining: '0', sent: 1 },
  ])('sends $sent of 2 requests when $remaining remain', async ({ remaining, sent }) => {
    handler = reply(200, allMatches, {
      'x-requests-available-minute': remaining,
      'x-requestcounter-reset': '42',
    });
    const client = createClient();

    expect(await client.fetchAllMatches(today)).toMatchObject({ ok: true });
    await client.fetchAllMatches(today);

    expect(requests).toHaveLength(sent);
  });

  it('waits for the reset after a 429', async () => {
    handler = reply(429, '{"errorCode":429}', {
      'x-requests-available-minute': '0',
      'x-requestcounter-reset': '42',
    });

    expect(await createClient().fetchAllMatches(today)).toEqual({
      ok: false,
      error: { kind: 'rate-limited', retryAfterMs: 42_000 },
    });
  });
});
