import { randomUUID } from 'node:crypto';
import { errorResponseSchema, spoilerSettingsSchema } from '@projectu/core-schemas';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import {
  appSettings,
  competition,
  eventWatch,
  spoilerSetting,
  sportEvent,
} from '../../db/schema/index.ts';
import { createSpoilerService } from './spoiler.service.ts';

const database = await createTestDatabase();
const { db } = database;

const firstMark = new Date('2026-12-12T18:00:00Z');
const laterMark = new Date('2026-12-13T09:30:00Z');

let now = firstMark;
const spoilers = createSpoilerService({ db, clock: () => now });

let app = buildTestApp();
let cookie = '';

beforeEach(async () => {
  now = firstMark;
  await db.delete(sportEvent);
  await db.delete(spoilerSetting);
  await db.insert(spoilerSetting).values([
    { sport: 'football', enabled: true },
    { sport: 'f1', enabled: true },
  ]);
  await db.update(appSettings).set({ spoilerAutoRevealHours: 24 });
  const testSessions = createTestSessions();
  app = buildTestApp({ sessions: testSessions.sessions, spoilers: { spoilers } });
  cookie = await testSessions.signIn();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

const insertEvent = async (): Promise<string> => {
  const [premierLeague] = await db.select().from(competition).where(eq(competition.code, 'PL'));
  if (premierLeague === undefined) throw new Error('The PL competition is not seeded');
  const [event] = await db
    .insert(sportEvent)
    .values({
      kind: 'football_match',
      sport: 'football',
      competitionId: premierLeague.id,
      provider: 'football_data',
      externalId: randomUUID(),
      startsAt: new Date('2026-12-12T15:00:00Z'),
      endsAt: new Date('2026-12-12T17:00:00Z'),
      status: 'finished',
      finishedAt: new Date('2026-12-12T16:55:00Z'),
      isFollowed: true,
    })
    .returning({ id: sportEvent.id });
  if (event === undefined) throw new Error('Insert returned no sport event');
  return event.id;
};

const readSettings = async () => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/sports/spoiler-settings',
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return spoilerSettingsSchema.parse(response.json());
};

const patchSettings = (payload: object) =>
  app.inject({
    method: 'PATCH',
    url: '/api/sports/spoiler-settings',
    headers: { cookie, origin: testAppOrigin },
    payload,
  });

const setWatched = (method: 'PUT' | 'DELETE', eventId: string) =>
  app.inject({
    method,
    url: `/api/sports/events/${eventId}/watch`,
    headers: { cookie, origin: testAppOrigin },
  });

const watches = () => db.select().from(eventWatch);

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

const defaults = { enabled: { football: true, f1: true }, autoRevealHours: 24 };

describe('spoiler_setting seed', () => {
  it('turns spoiler mode on for every sport in a new database', async () => {
    const fresh = await createTestDatabase();
    try {
      expect(await fresh.db.select().from(spoilerSetting)).toEqual([
        { sport: 'football', enabled: true },
        { sport: 'f1', enabled: true },
      ]);
    } finally {
      await fresh.drop();
    }
  });
});

describe('GET /api/sports/spoiler-settings', () => {
  it('returns the switch of every sport and the auto-reveal time', async () => {
    expect(await readSettings()).toEqual(defaults);
  });

  it('reports a sport without a row as protected', async () => {
    await db.delete(spoilerSetting).where(eq(spoilerSetting.sport, 'f1'));

    expect(await readSettings()).toEqual(defaults);
  });
});

describe('PATCH /api/sports/spoiler-settings', () => {
  it.each([
    [
      'one sport',
      { enabled: { football: false } },
      { enabled: { football: false, f1: true }, autoRevealHours: 24 },
    ],
    [
      'the auto-reveal time',
      { autoRevealHours: 48 },
      { enabled: { football: true, f1: true }, autoRevealHours: 48 },
    ],
    [
      'everything',
      { enabled: { football: false, f1: false }, autoRevealHours: 720 },
      { enabled: { football: false, f1: false }, autoRevealHours: 720 },
    ],
  ])('changes %s and keeps the rest', async (_case, changes, expected) => {
    const response = await patchSettings(changes);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(expected);
    expect(await readSettings()).toEqual(expected);
  });

  it('turns a sport off and on again', async () => {
    await patchSettings({ enabled: { f1: false } });
    const response = await patchSettings({ enabled: { f1: true } });

    expect(response.json()).toEqual(defaults);
  });

  it('stores a sport whose row is missing', async () => {
    await db.delete(spoilerSetting).where(eq(spoilerSetting.sport, 'f1'));

    await patchSettings({ enabled: { f1: false } });

    expect((await readSettings()).enabled).toEqual({ football: true, f1: false });
  });

  it.each([
    ['an empty body', {}],
    ['an unknown sport', { enabled: { football: false, tennis: false } }],
    ['0 hours', { enabled: { football: false }, autoRevealHours: 0 }],
    ['721 hours', { enabled: { football: false }, autoRevealHours: 721 }],
    ['a fraction of an hour', { autoRevealHours: 1.5 }],
  ])('rejects %s with 400 and changes nothing', async (_case, body) => {
    const response = await patchSettings(body);

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await readSettings()).toEqual(defaults);
  });
});

describe('PUT /api/sports/events/:id/watch', () => {
  it('marks only that event; repeating it keeps the first time', async () => {
    const eventId = await insertEvent();
    await insertEvent();

    expect((await setWatched('PUT', eventId)).statusCode).toBe(204);
    now = laterMark;
    expect((await setWatched('PUT', eventId)).statusCode).toBe(204);

    expect(await watches()).toEqual([{ eventId, watchedAt: firstMark }]);
  });

  it('stores one mark for simultaneous requests', async () => {
    const eventId = await insertEvent();

    const responses = await Promise.all([1, 2, 3].map(() => setWatched('PUT', eventId)));

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([204, 204, 204]);
    expect(await watches()).toHaveLength(1);
  });

  it('answers 404 for an event that does not exist', async () => {
    const response = await setWatched('PUT', randomUUID());

    expect(response.statusCode).toBe(404);
    expect(errorCodeOf(response)).toBe('sport-event-not-found');
    expect(await watches()).toEqual([]);
  });

  it('answers 400 for a malformed id', async () => {
    const response = await setWatched('PUT', 'not-a-uuid');

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
  });

  it('loses the mark together with a deleted event', async () => {
    const eventId = await insertEvent();
    await setWatched('PUT', eventId);

    await db.delete(sportEvent).where(eq(sportEvent.id, eventId));

    expect(await watches()).toEqual([]);
  });
});

describe('DELETE /api/sports/events/:id/watch', () => {
  it('removes only the mark of that event and is repeatable', async () => {
    const eventId = await insertEvent();
    const otherId = await insertEvent();
    await setWatched('PUT', eventId);
    await setWatched('PUT', otherId);

    expect((await setWatched('DELETE', eventId)).statusCode).toBe(204);
    expect((await setWatched('DELETE', eventId)).statusCode).toBe(204);

    expect(await watches()).toEqual([{ eventId: otherId, watchedAt: firstMark }]);
  });

  it('lets an event be marked again with a new time', async () => {
    const eventId = await insertEvent();
    await setWatched('PUT', eventId);
    await setWatched('DELETE', eventId);

    now = laterMark;
    await setWatched('PUT', eventId);

    expect(await watches()).toEqual([{ eventId, watchedAt: laterMark }]);
  });

  it('answers 204 for an event that does not exist', async () => {
    expect((await setWatched('DELETE', randomUUID())).statusCode).toBe(204);
  });
});

describe('inside a transaction of the caller', () => {
  it('keeps the transaction usable after an unknown event', async () => {
    const eventId = await insertEvent();

    await db.transaction(async (transaction) => {
      const joined = createSpoilerService({ db: transaction, clock: () => now });
      expect(await joined.markWatched(randomUUID())).toBe('event-not-found');
      expect(await joined.markWatched(eventId)).toBe('watched');
    });

    expect(await watches()).toEqual([{ eventId, watchedAt: firstMark }]);
  });
});

describe('spoiler routes without a session or the `api` role', () => {
  const routes = [
    ['GET', '/api/sports/spoiler-settings'],
    ['PATCH', '/api/sports/spoiler-settings'],
    ['PUT', `/api/sports/events/${randomUUID()}/watch`],
    ['DELETE', `/api/sports/events/${randomUUID()}/watch`],
  ] as const;

  it.each(routes)('%s %s answers 401 without a session', async (method, url) => {
    const response = await app.inject({ method, url, headers: { origin: testAppOrigin } });

    expect(response.statusCode).toBe(401);
  });

  it.each(routes)('%s %s does not exist without the `api` role', async (method, url) => {
    const testSessions = createTestSessions();
    const worker = buildTestApp({ sessions: testSessions.sessions });
    const response = await worker.inject({
      method,
      url,
      headers: { cookie: await testSessions.signIn(), origin: testAppOrigin },
    });
    await worker.close();

    expect(response.statusCode).toBe(404);
  });
});
