import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { createDatabase } from '../../db/client.ts';
import { apiCache } from '../../db/schema/index.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import { createOpenF1Cache, neverExpires } from './cache.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

const sessionEndsAt = new Date('2026-12-06T15:00:00Z');
const finalAt = new Date('2026-12-06T18:00:00Z');
const cacheKey = 'stints?session_key=11436';
const payload = [{ driver_number: 3, lap_start: 1, tyre_age_at_start: null, pace: 87.335 }];

let now = finalAt;
const loggedErrors: object[] = [];
const log: JobLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: (fields) => loggedErrors.push(fields),
};
const cache = createOpenF1Cache({ db, clock: () => now, log });

beforeEach(async () => {
  await db.delete(apiCache);
  now = finalAt;
  loggedErrors.length = 0;
});

describe('createOpenF1Cache', () => {
  it('keeps the data of a past session for good', async () => {
    await cache.write({ cacheKey, payload, sessionEndsAt });
    now = new Date('2046-12-06T18:00:00Z');

    expect(await cache.read(cacheKey)).toEqual(payload);
    expect(await db.select().from(apiCache)).toEqual([
      {
        source: 'openf1',
        cacheKey,
        payload,
        httpStatus: 200,
        etag: null,
        fetchedAt: finalAt,
        expiresAt: neverExpires,
      },
    ]);
  });

  it('has nothing for another key or another source', async () => {
    await cache.write({ cacheKey, payload, sessionEndsAt });
    await db.update(apiCache).set({ source: 'jolpica' }).where(eq(apiCache.cacheKey, cacheKey));

    expect(await cache.read(cacheKey)).toBeUndefined();
    expect(await cache.read('stints?session_key=1')).toBeUndefined();
  });

  it('replaces an entry that was fetched again', async () => {
    await cache.write({ cacheKey, payload: [{ old: true }], sessionEndsAt });
    await cache.write({ cacheKey, payload, sessionEndsAt });

    expect(await cache.read(cacheKey)).toEqual(payload);
  });

  it.each([
    {
      name: 'data less than 3 h after the scheduled end',
      at: new Date(finalAt.getTime() - 1),
      rows: payload,
    },
    { name: 'an empty answer', at: finalAt, rows: [] },
  ])('does not keep $name', async ({ at, rows }) => {
    now = at;
    await cache.write({ cacheKey, payload: rows, sessionEndsAt });

    expect(await db.select().from(apiCache)).toEqual([]);
  });

  it('logs a database problem instead of failing the call', async () => {
    const unreachable = createDatabase({
      url: 'postgres://nobody@127.0.0.1:1/none',
      maxConnections: 1,
      onPoolError: () => undefined,
    });
    const broken = createOpenF1Cache({ db: unreachable.db, clock: () => now, log });

    expect(await broken.read(cacheKey)).toBeUndefined();
    await broken.write({ cacheKey, payload, sessionEndsAt });

    expect(loggedErrors).toMatchObject([{ cacheKey }, { cacheKey }]);
    await unreachable.close();
  });
});
