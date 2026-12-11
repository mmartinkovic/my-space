import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createFetchJson } from '../http/fetch-json.ts';
import { createLimiter } from '../http/limiter.ts';
import { createOpenF1Client } from './client.ts';

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

const readFixture = (name: string) => readFile(new URL(`./__fixtures__/${name}`, import.meta.url));
const sessions2026 = await readFixture('sessions-2026.json');
const raceResult = await readFixture('session-result-race.json');
/** OpenF1's real answer for a query without matches. */
const noResults = '{"detail":"No results found."}';

const reply =
  (status: number, body: string | Buffer): Handler =>
  (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
  };

let handler = reply(200, sessions2026);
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
  throw new Error('fake OpenF1 has no TCP address');
}

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const recorded: string[] = [];

beforeEach(() => {
  handler = reply(200, sessions2026);
  requests.length = 0;
  recorded.length = 0;
});

const ignore = () => undefined;
const client = createOpenF1Client({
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
  baseUrl: new URL(`http://127.0.0.1:${String(address.port)}/v1/`),
});

const requestLines = () => requests.map(({ method, url }) => `${String(method)} ${String(url)}`);

describe('fetchSessions', () => {
  it('requests the sessions of the season as the dashboard and maps them', async () => {
    const result = await client.fetchSessions({ year: 2026 });

    expect(requestLines()).toEqual(['GET /v1/sessions?year=2026']);
    expect(requests[0]?.headers['user-agent']).toBe('projectu-dashboard');
    expect(recorded).toEqual(['openf1: ok']);
    expect(result.ok && result.data.length).toBe(125);
  });

  it('returns no sessions for a season OpenF1 has nothing for', async () => {
    handler = reply(404, noResults);

    expect(await client.fetchSessions({ year: 2030 })).toEqual({ ok: true, data: [] });
    expect(recorded).toEqual(['openf1: ok']);
  });

  it('returns a source failure for an unexpected response', async () => {
    handler = reply(200, '[{"session_key":"11234"}]');

    const result = await client.fetchSessions({ year: 2026 });

    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid-response' } });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatch(/^openf1: Invalid response: /);
  });

  it.each([2022, 2026.5, Number.NaN])('refuses year %s without a request', async (year) => {
    await expect(client.fetchSessions({ year })).rejects.toThrow(RangeError);
    expect(requests).toEqual([]);
  });
});

describe('fetchSessionResult', () => {
  it('requests the classification of the session and maps it', async () => {
    handler = reply(200, raceResult);

    const result = await client.fetchSessionResult({ sessionKey: 11436 });

    expect(requestLines()).toEqual(['GET /v1/session_result?session_key=11436']);
    expect(result.ok && result.data.map(({ position }) => position).slice(0, 3)).toEqual([1, 2, 3]);
  });

  it('returns an empty classification while OpenF1 has none', async () => {
    handler = reply(404, noResults);

    expect(await client.fetchSessionResult({ sessionKey: 11413 })).toEqual({ ok: true, data: [] });
    expect(recorded).toEqual(['openf1: ok']);
  });

  it('returns a source failure for any other 404', async () => {
    handler = reply(404, '{"detail":"Not Found"}');

    expect(await client.fetchSessionResult({ sessionKey: 11413 })).toMatchObject({
      ok: false,
      error: { kind: 'http-status', status: 404 },
    });
    expect(recorded).toEqual(['openf1: Unexpected HTTP status 404']);
  });

  it.each([0, -1, 1.5])('refuses session key %s without a request', async (sessionKey) => {
    await expect(client.fetchSessionResult({ sessionKey })).rejects.toThrow(RangeError);
    expect(requests).toEqual([]);
  });
});
