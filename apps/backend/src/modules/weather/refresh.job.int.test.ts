import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { apiCache, weatherLocation } from '../../db/schema/index.ts';
import type { ForecastsRequest, OpenMeteoClient } from '../../integrations/open-meteo/client.ts';
import {
  forecastResponseSchema,
  type OpenMeteoForecast,
} from '../../integrations/open-meteo/schemas.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import { createForecastRepository } from './forecast.repository.ts';
import { createWeatherRefreshJob } from './refresh.job.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

const recorded = forecastResponseSchema(3).parse(
  JSON.parse(
    await readFile(
      new URL('../../integrations/open-meteo/__fixtures__/forecast-multi.json', import.meta.url),
      'utf8',
    ),
  ),
);

const refreshedAt = new Date('2026-12-21T09:00:03Z');
const nextRefreshAt = new Date('2026-12-21T09:30:02Z');
let now = refreshedAt;
let forecasts: readonly OpenMeteoForecast[] = recorded;
let isSourceDown = false;
const requests: ForecastsRequest[] = [];
const logged: { readonly fields: object; readonly message: string }[] = [];

const openMeteo: OpenMeteoClient = {
  fetchForecasts: (request) => {
    requests.push(request);
    return Promise.resolve(
      isSourceDown
        ? { ok: false, error: { kind: 'http-status', status: 503, bodySample: '' } }
        : { ok: true, data: { forecasts, callCost: request.locations.length } },
    );
  },
};
const record = (fields: object, message: string) => logged.push({ fields, message });
const log: JobLogger = { info: record, warn: record, error: record };

const job = createWeatherRefreshJob({ db, openMeteo, clock: () => now, log });
const repository = createForecastRepository({ db, log });
const { signal } = new AbortController();
const refresh = () => job.handler({ jobId: 'test', data: null, signal });

const berlin = { name: 'Berlin', latitude: 52.52, longitude: 13.405, sortOrder: 0 };
const paris = { name: 'Paris', latitude: 48.8566, longitude: 2.3522, sortOrder: 1 };
const reykjavik = { name: 'Reykjavík', latitude: 64.1466, longitude: -21.9426, sortOrder: 2 };

/** Current temperature and age of the stored forecasts by location name. */
const storedByName = async () => {
  const stored = await repository.readAll();
  const locations = await db.select().from(weatherLocation).orderBy(weatherLocation.sortOrder);
  return locations.map(({ id, name }) => {
    const entry = stored.get(id);
    return [name, entry?.forecast.current.temperature, entry?.fetchedAt];
  });
};

beforeEach(async () => {
  await db.delete(apiCache);
  await db.delete(weatherLocation);
  now = refreshedAt;
  forecasts = recorded;
  isSourceDown = false;
  requests.length = 0;
  logged.length = 0;
});

describe('weather.refresh', () => {
  it('runs every 30 minutes', () => {
    expect(job).toMatchObject({ name: 'weather.refresh', cronUtc: '*/30 * * * *' });
  });

  it('stores the forecast of every location from one request in the time zone of the app', async () => {
    // Inserted out of order: the request follows `sort_order`.
    await db.insert(weatherLocation).values([reykjavik, berlin, paris]);

    await refresh();

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      locations: [berlin, paris, reykjavik].map(({ latitude, longitude }) => ({
        latitude,
        longitude,
      })),
      zone: 'Europe/Bratislava',
      signal,
    });
    expect(await storedByName()).toEqual([
      ['Berlin', 4.4, refreshedAt],
      ['Paris', 7.9, refreshedAt],
      ['Reykjavík', 0.5, refreshedAt],
    ]);
    expect(logged).toEqual([
      { fields: { locations: 3, callCost: 3 }, message: 'weather refreshed' },
    ]);
  });

  it('expires a forecast after 30 minutes and still serves it', async () => {
    await db.insert(weatherLocation).values(berlin);
    forecasts = recorded.slice(0, 1);

    await refresh();

    expect(await db.select({ expiresAt: apiCache.expiresAt }).from(apiCache)).toEqual([
      { expiresAt: new Date('2026-12-21T09:30:03Z') },
    ]);
    now = new Date('2026-12-23T09:00:00Z');
    expect(await storedByName()).toEqual([['Berlin', 4.4, refreshedAt]]);
  });

  it('replaces the forecasts on the next run and drops those of removed locations', async () => {
    await db.insert(weatherLocation).values([berlin, paris]);
    forecasts = recorded.slice(0, 2);
    await refresh();
    await db.delete(weatherLocation).where(eq(weatherLocation.name, 'Berlin'));
    forecasts = recorded.slice(2);
    now = nextRefreshAt;

    await refresh();

    expect(await storedByName()).toEqual([['Paris', 0.5, nextRefreshAt]]);
    expect(await db.$count(apiCache)).toBe(1);
  });

  it('keeps the last forecasts and fails when the source is down', async () => {
    await db.insert(weatherLocation).values(berlin);
    forecasts = recorded.slice(0, 1);
    await refresh();
    isSourceDown = true;
    now = nextRefreshAt;

    await expect(refresh()).rejects.toThrow('Weather not refreshed: Unexpected HTTP status 503');

    expect(await storedByName()).toEqual([['Berlin', 4.4, refreshedAt]]);
  });

  it('asks for nothing without locations and leaves other cached data alone', async () => {
    const other = {
      payload: {},
      httpStatus: 200,
      fetchedAt: refreshedAt,
      expiresAt: nextRefreshAt,
    };
    await db.insert(apiCache).values([
      { ...other, source: 'open_meteo', cacheKey: 'forecast:removed-location' },
      { ...other, source: 'open_meteo', cacheKey: 'search:berlin' },
      { ...other, source: 'openf1', cacheKey: 'forecast:1' },
    ]);

    await refresh();

    expect(requests).toEqual([]);
    expect(
      await db.select({ key: apiCache.cacheKey }).from(apiCache).orderBy(apiCache.cacheKey),
    ).toEqual([{ key: 'forecast:1' }, { key: 'search:berlin' }]);
  });
});

describe('readAll', () => {
  it('skips and logs an entry it cannot read', async () => {
    await db.insert(weatherLocation).values(berlin);
    forecasts = recorded.slice(0, 1);
    await refresh();
    await db.update(apiCache).set({ payload: { current: {} } });
    logged.length = 0;

    expect((await repository.readAll()).size).toBe(0);
    expect(logged).toMatchObject([{ message: 'stored forecast is unreadable' }]);
  });
});
