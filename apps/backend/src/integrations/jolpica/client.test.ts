import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createFetchJson } from '../http/fetch-json.ts';
import { createLimiter } from '../http/limiter.ts';
import { createJolpicaClient } from './client.ts';

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

const loadFixture = (name: string) => readFile(new URL(`./__fixtures__/${name}`, import.meta.url));

const schedule2026 = await loadFixture('races-2026.json');
const winnersMiami = await loadFixture('winners-miami.json');
const emptyResult = await loadFixture('results-2027-1-empty.json');

const reply =
  (status: number, body: string | Buffer): Handler =>
  (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
  };

let handler = reply(200, schedule2026);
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
  throw new Error('fake Jolpica has no TCP address');
}

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const recorded: string[] = [];

beforeEach(() => {
  handler = reply(200, schedule2026);
  requests.length = 0;
  recorded.length = 0;
});

const ignore = () => undefined;
const client = createJolpicaClient({
  fetchJson: createFetchJson({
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
    clock: () => new Date('2026-12-11T00:00:00Z'),
  }),
  limiter: createLimiter([{ burst: 10, intervalMs: 1 }]),
  baseUrl: new URL(`http://127.0.0.1:${String(address.port)}/ergast/f1/`),
});

describe('fetchSeasonSchedule', () => {
  it('requests the whole season as the dashboard and maps the weekends', async () => {
    const result = await client.fetchSeasonSchedule({ season: 2026 });

    expect(requests.map(({ method, url }) => `${String(method)} ${String(url)}`)).toEqual([
      'GET /ergast/f1/2026/races/?limit=100',
    ]);
    expect(requests[0]?.headers['user-agent']).toBe('projectu-dashboard');
    expect(recorded).toEqual(['jolpica: ok']);
    expect(result.ok && result.data.map(({ round, isSprint }) => ({ round, isSprint }))).toEqual(
      expect.arrayContaining([
        { round: 1, isSprint: false },
        { round: 2, isSprint: true },
      ]),
    );
    expect(result.ok && result.data.length).toBe(23);
  });

  it('returns a source failure for an unexpected response', async () => {
    handler = reply(200, '{"MRData":{"total":"0"}}');

    const result = await client.fetchSeasonSchedule({ season: 2026 });

    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid-response' } });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatch(/^jolpica: Invalid response: /);
  });

  it('returns a source failure for an error status', async () => {
    handler = reply(503, 'unavailable');

    expect(await client.fetchSeasonSchedule({ season: 2026 })).toMatchObject({
      ok: false,
      error: { kind: 'http-status', status: 503 },
    });
  });

  it.each([1949, 2026.5, Number.NaN])('refuses season %s without a request', async (season) => {
    await expect(client.fetchSeasonSchedule({ season })).rejects.toThrow(RangeError);
    expect(requests).toEqual([]);
  });
});

describe('fetchCircuitWinners', () => {
  it('requests all winners of the circuit and maps them newest first', async () => {
    handler = reply(200, winnersMiami);

    const result = await client.fetchCircuitWinners({ jolpicaCircuitId: 'miami' });

    expect(requests.map(({ method, url }) => `${String(method)} ${String(url)}`)).toEqual([
      'GET /ergast/f1/circuits/miami/results/1/?limit=100',
    ]);
    expect(recorded).toEqual(['jolpica: ok']);
    expect(result.ok && result.data.map(({ season }) => season)).toEqual([
      2026, 2025, 2024, 2023, 2022,
    ]);
  });

  it('returns a source failure for an error status', async () => {
    handler = reply(503, 'unavailable');

    expect(await client.fetchCircuitWinners({ jolpicaCircuitId: 'miami' })).toMatchObject({
      ok: false,
      error: { kind: 'http-status', status: 503 },
    });
  });

  it.each(['', '..', 'monza/../spa', 'monza?limit=1', 'Monza'])(
    'refuses the circuit id "%s" without a request',
    async (jolpicaCircuitId) => {
      await expect(client.fetchCircuitWinners({ jolpicaCircuitId })).rejects.toThrow(RangeError);
      expect(requests).toEqual([]);
    },
  );
});

const { signal } = new AbortController();

describe.each([
  {
    call: 'fetchRaceResult' as const,
    path: 'results',
    fixture: 'results-2026-1.json',
    round: 1,
    rows: 22,
  },
  {
    call: 'fetchSprintResult' as const,
    path: 'sprint',
    fixture: 'sprint-2026-4.json',
    round: 4,
    rows: 22,
  },
  {
    call: 'fetchQualifyingResult' as const,
    path: 'qualifying',
    fixture: 'qualifying-2026-1.json',
    round: 1,
    rows: 19,
  },
])('$call', ({ call, path, fixture, round, rows }) => {
  it('requests one round and maps its rows', async () => {
    handler = reply(200, await loadFixture(fixture));

    const result = await client[call]({ season: 2026, round, signal });

    expect(requests.map(({ method, url }) => `${String(method)} ${String(url)}`)).toEqual([
      `GET /ergast/f1/2026/${String(round)}/${path}/?limit=100`,
    ]);
    expect(recorded).toEqual(['jolpica: ok']);
    expect(result.ok && result.data.length).toBe(rows);
  });

  it('returns no rows while there is no result', async () => {
    handler = reply(200, emptyResult);

    expect(await client[call]({ season: 2027, round: 1 })).toEqual({ ok: true, data: [] });
    expect(recorded).toEqual(['jolpica: ok']);
  });

  it('returns a source failure for an error status', async () => {
    handler = reply(503, 'unavailable');

    expect(await client[call]({ season: 2026, round })).toMatchObject({
      ok: false,
      error: { kind: 'http-status', status: 503 },
    });
  });

  it.each([
    { season: 1949, round: 1 },
    { season: 2026.5, round: 1 },
    { season: 2026, round: 0 },
    { season: 2026, round: 100 },
    { season: 2026, round: 1.5 },
    { season: 2026, round: Number.NaN },
  ])('refuses round $round of season $season without a request', async (request) => {
    await expect(client[call](request)).rejects.toThrow(RangeError);
    expect(requests).toEqual([]);
  });
});

describe.each([
  { call: 'fetchSeasonDrivers' as const, path: 'drivers', fixture: 'drivers-2026.json', rows: 37 },
  {
    call: 'fetchSeasonConstructors' as const,
    path: 'constructors',
    fixture: 'constructors-2026.json',
    rows: 11,
  },
])('$call', ({ call, path, fixture, rows }) => {
  it('requests the whole season and maps its entries', async () => {
    handler = reply(200, await loadFixture(fixture));

    const result = await client[call]({ season: 2026 });

    expect(requests.map(({ method, url }) => `${String(method)} ${String(url)}`)).toEqual([
      `GET /ergast/f1/2026/${path}/?limit=100`,
    ]);
    expect(recorded).toEqual(['jolpica: ok']);
    expect(result.ok && result.data.length).toBe(rows);
  });

  it('returns a source failure for an error status', async () => {
    handler = reply(503, 'unavailable');

    expect(await client[call]({ season: 2026 })).toMatchObject({
      ok: false,
      error: { kind: 'http-status', status: 503 },
    });
  });

  it.each([1949, 2026.5, Number.NaN])('refuses season %s without a request', async (season) => {
    await expect(client[call]({ season })).rejects.toThrow(RangeError);
    expect(requests).toEqual([]);
  });
});
