import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createFetchJson } from '../http/fetch-json.ts';
import { createLimiter } from '../http/limiter.ts';
import { createOpenMeteoClient } from './client.ts';

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

const readFixture = (name: string) =>
  readFile(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8');
const multi = await readFixture('forecast-multi.json');
const single = await readFixture('forecast-single.json');

const reply =
  (status: number, body: string, headers: Record<string, string> = {}): Handler =>
  (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json', ...headers });
    response.end(body);
  };

let handler = reply(200, multi);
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
  throw new Error('fake Open-Meteo has no TCP address');
}

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const recorded: string[] = [];
const logged: object[] = [];
beforeEach(() => {
  requests.length = 0;
  recorded.length = 0;
  logged.length = 0;
});

const record = (fields: object) => logged.push(fields);
const client = createOpenMeteoClient({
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
    log: { info: record, warn: record, error: record },
    clock: () => new Date('2026-12-21T09:00:00Z'),
  }),
  limiter: createLimiter([{ burst: 100, intervalMs: 1 }]),
  baseUrl: new URL(`http://127.0.0.1:${String(address.port)}/v1/`),
});

const berlin = { latitude: 52.52, longitude: 13.405 };
const paris = { latitude: 48.8566, longitude: 2.3522 };
const reykjavik = { latitude: 64.1466, longitude: -21.9426 };
const zone = 'Europe/Bratislava';

describe('fetchForecasts', () => {
  it('asks for all locations in one request', async () => {
    handler = reply(200, multi, { 'x-ratelimit-cost': '3.0' });

    const result = await client.fetchForecasts({ locations: [berlin, paris, reykjavik], zone });

    expect(requests).toHaveLength(1);
    const url = new URL(requests[0]?.url ?? '', 'http://localhost');
    expect(url.pathname).toBe('/v1/forecast');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      latitude: '52.52,48.8566,64.1466',
      longitude: '13.405,2.3522,-21.9426',
      current: 'temperature_2m,weather_code,wind_speed_10m',
      daily:
        'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
      timezone: zone,
      timeformat: 'unixtime',
      forecast_days: '3',
    });
    expect(result).toMatchObject({
      ok: true,
      data: {
        callCost: 3,
        forecasts: [
          { current: { temperature_2m: 4.4 } },
          { current: { temperature_2m: 7.9 } },
          { current: { temperature_2m: 0.5 } },
        ],
      },
    });
    expect(recorded).toEqual(['open_meteo: ok']);
  });

  it('reads the bare object Open-Meteo sends for a single location', async () => {
    handler = reply(200, single);

    expect(await client.fetchForecasts({ locations: [berlin], zone })).toMatchObject({
      ok: true,
      data: { forecasts: [{ current: { temperature_2m: 4.4 } }] },
    });
  });

  it('leaves out the coordinates of the response', async () => {
    handler = reply(200, single);

    const result = await client.fetchForecasts({ locations: [berlin], zone });

    expect(JSON.stringify(result)).not.toMatch(/latitude|longitude/);
  });

  it.each<[string, Record<string, string>]>([
    ['is missing', {}],
    ['is unreadable', { 'x-ratelimit-cost': 'free' }],
  ])('has no call cost when the header %s', async (_case, headers) => {
    handler = reply(200, single, headers);

    expect(await client.fetchForecasts({ locations: [berlin], zone })).toMatchObject({
      ok: true,
      data: { callCost: null },
    });
  });

  it.each([
    { name: 'fewer forecasts than locations', body: multi, locations: [berlin, paris] },
    { name: 'a list for a single location', body: multi, locations: [berlin] },
    { name: 'another shape', body: '[{"latitude":52.52},{}]', locations: [berlin, paris] },
  ])('fails for $name, without logging the coordinates', async ({ body, locations }) => {
    handler = reply(200, body);

    expect(await client.fetchForecasts({ locations, zone })).toMatchObject({
      ok: false,
      error: { kind: 'invalid-response' },
    });
    expect(recorded).toEqual([expect.stringMatching(/^open_meteo: Invalid response/)]);
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain('52.5');
  });

  it('returns the failure of the source', async () => {
    handler = reply(400, '{"reason":"Latitude must be in range of -90 to 90°.","error":true}');

    expect(await client.fetchForecasts({ locations: [berlin], zone })).toMatchObject({
      ok: false,
      error: { kind: 'http-status', status: 400 },
    });
  });

  it('refuses a request without locations', async () => {
    await expect(client.fetchForecasts({ locations: [], zone })).rejects.toThrow(RangeError);
    expect(requests).toEqual([]);
  });
});
