import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestDatabase } from '../../../test/db.ts';
import {
  competition,
  f1Circuit,
  f1Session,
  f1Weekend,
  notification,
  sportEvent,
} from '../../db/schema/index.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createLimiter } from '../../integrations/http/limiter.ts';
import { createJolpicaClient } from '../../integrations/jolpica/client.ts';
import { createF1ScheduleSyncJob } from './sync.job.ts';

const startSchema = z.object({ date: z.string(), time: z.string() });
const raceSchema = z.looseObject({
  season: z.string(),
  round: z.string(),
  Circuit: z.looseObject({ circuitId: z.string(), circuitName: z.string() }),
  FirstPractice: startSchema,
  SecondPractice: startSchema.optional(),
});
type Race = z.infer<typeof raceSchema>;

const races2026 = z
  .object({ MRData: z.object({ RaceTable: z.object({ Races: z.array(raceSchema) }) }) })
  .parse(
    JSON.parse(
      await readFile(
        new URL('../../integrations/jolpica/__fixtures__/races-2026.json', import.meta.url),
        'utf8',
      ),
    ),
  ).MRData.RaceTable.Races;

const race = (round: number): Race => {
  const found = races2026.find((candidate) => candidate.round === String(round));
  if (found === undefined) throw new Error(`The fixture has no round ${String(round)}`);
  return found;
};

let status = 200;
let races: readonly Race[] = [];
const requestedPaths: (string | undefined)[] = [];
/** Stands in for api.jolpi.ca. */
const server = createServer((request, response) => {
  requestedPaths.push(request.url);
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(
    JSON.stringify({ MRData: { total: String(races.length), RaceTable: { Races: races } } }),
  );
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('fake Jolpica has no TCP address');
}

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const firstSync = new Date('2026-03-01T04:20:00Z');
const secondSync = new Date('2026-03-02T04:20:00Z');
let now = firstSync;

const ignore = () => undefined;
const logged: { readonly fields: object; readonly message: string }[] = [];
const job = createF1ScheduleSyncJob({
  db,
  jolpica: createJolpicaClient({
    fetchJson: createFetchJson({
      status: {
        recordSuccess: () => Promise.resolve(),
        recordFailure: () => Promise.resolve(),
      },
      log: { info: ignore, warn: ignore, error: ignore },
      clock: () => now,
    }),
    limiter: createLimiter([{ burst: 100, intervalMs: 1 }]),
    baseUrl: new URL(`http://127.0.0.1:${String(address.port)}/ergast/f1/`),
  }),
  clock: () => now,
  log: {
    info: (fields, message) => logged.push({ fields, message }),
    warn: (fields, message) => logged.push({ fields, message }),
    error: ignore,
  },
});

const sync = async (at: Date, published: readonly Race[]) => {
  now = at;
  races = published;
  await job.handler({ jobId: 'test', data: null, signal: new AbortController().signal });
};

/** The stored calendar in order of start, as the sports calendar will read it. */
const storedSessions = () =>
  db
    .select({
      id: sportEvent.id,
      round: f1Weekend.round,
      circuit: f1Circuit.jolpicaCircuitId,
      type: f1Session.sessionType,
      startsAt: sportEvent.startsAt,
      endsAt: sportEvent.endsAt,
      status: sportEvent.status,
      finishedAt: sportEvent.finishedAt,
      isFollowed: sportEvent.isFollowed,
      updatedAt: sportEvent.updatedAt,
    })
    .from(sportEvent)
    .innerJoin(f1Session, eq(f1Session.eventId, sportEvent.id))
    .innerJoin(f1Weekend, eq(f1Weekend.id, f1Session.weekendId))
    .innerJoin(f1Circuit, eq(f1Circuit.id, f1Weekend.circuitId))
    .orderBy(asc(sportEvent.startsAt));

const storedSession = async (round: number, type: string) => {
  const found = (await storedSessions()).find(
    (session) => session.round === round && session.type === type,
  );
  if (found === undefined) throw new Error(`Round ${String(round)} has no ${type}`);
  return found;
};

const finish = (eventId: string, finishedAt: Date) =>
  db
    .update(sportEvent)
    .set({ status: 'finished', finishedAt, endsAt: finishedAt })
    .where(eq(sportEvent.id, eventId));

beforeEach(async () => {
  await db.delete(sportEvent);
  await db.delete(f1Weekend);
  await db.delete(f1Circuit);
  await db.delete(competition).where(eq(competition.code, 'F1'));
  status = 200;
  requestedPaths.length = 0;
  logged.length = 0;
});

describe('f1.sync-schedule', () => {
  it('stores the whole season of the current year, every session followed', async () => {
    await sync(firstSync, races2026);

    expect(requestedPaths).toEqual(['/ergast/f1/2026/races/?limit=100']);
    expect(await db.$count(f1Weekend, eq(f1Weekend.season, 2026))).toBe(23);
    const sessions = await storedSessions();
    // 4 sessions and the race in all 23 rounds.
    expect(sessions).toHaveLength(115);
    expect(sessions.every(({ isFollowed }) => isFollowed)).toBe(true);
    expect(sessions[0]).toMatchObject({
      round: 1,
      circuit: 'albert_park',
      type: 'fp1',
      startsAt: new Date('2026-03-06T01:30:00Z'),
      endsAt: new Date('2026-03-06T02:30:00Z'),
      status: 'scheduled',
      finishedAt: null,
      updatedAt: firstSync,
    });
    expect(await db.select().from(competition).where(eq(competition.code, 'F1'))).toMatchObject([
      { sport: 'f1', provider: 'jolpica', name: 'Formula 1', followed: true },
    ]);
    expect(logged).toEqual([
      {
        fields: {
          season: 2026,
          weekends: 23,
          changedSessions: 115,
          cancelledSessions: 0,
          removedWeekends: 0,
        },
        message: 'F1 schedule synced',
      },
    ]);
  });

  it('marks sprint weekends and keeps their own set of sessions', async () => {
    await sync(firstSync, [race(1), race(2)]);

    const weekends = await db
      .select({ round: f1Weekend.round, name: f1Weekend.name, isSprint: f1Weekend.isSprint })
      .from(f1Weekend)
      .orderBy(asc(f1Weekend.round));
    expect(weekends).toEqual([
      { round: 1, name: 'Australian Grand Prix', isSprint: false },
      { round: 2, name: 'Chinese Grand Prix', isSprint: true },
    ]);
    expect((await storedSessions()).map(({ round, type }) => `${String(round)} ${type}`)).toEqual([
      '1 fp1',
      '1 fp2',
      '1 fp3',
      '1 qualifying',
      '1 race',
      '2 fp1',
      '2 sprint_qualifying',
      '2 sprint',
      '2 qualifying',
      '2 race',
    ]);
  });

  it('changes nothing when the same calendar is synced again', async () => {
    await sync(firstSync, races2026);
    const before = await storedSessions();

    await sync(secondSync, races2026);

    expect(await storedSessions()).toEqual(before);
    expect(await db.$count(f1Weekend)).toBe(23);
    expect(await db.$count(competition, eq(competition.code, 'F1'))).toBe(1);
    expect(logged[1]?.fields).toMatchObject({
      changedSessions: 0,
      cancelledSessions: 0,
      removedWeekends: 0,
    });
  });

  it('moves a rescheduled session and keeps its event', async () => {
    await sync(firstSync, [race(1)]);
    const before = await storedSession(1, 'fp1');

    await sync(secondSync, [
      { ...race(1), FirstPractice: { date: '2026-03-06', time: '03:00:00Z' } },
    ]);

    expect(await storedSession(1, 'fp1')).toEqual({
      ...before,
      startsAt: new Date('2026-03-06T03:00:00Z'),
      endsAt: new Date('2026-03-06T04:00:00Z'),
      updatedAt: secondSync,
    });
    expect((await storedSession(1, 'race')).updatedAt).toEqual(firstSync);
  });

  it('updates a circuit the source has renamed', async () => {
    await sync(firstSync, [race(1)]);
    await sync(secondSync, [
      { ...race(1), Circuit: { ...race(1).Circuit, circuitName: 'Renamed Circuit' } },
    ]);

    expect(await db.select({ name: f1Circuit.name }).from(f1Circuit)).toEqual([
      { name: 'Renamed Circuit' },
    ]);
  });

  it('cancels a session dropped from its weekend and schedules it when it is listed again', async () => {
    await sync(firstSync, [race(1)]);
    const withoutSecondPractice: Race = { ...race(1), SecondPractice: undefined };

    await sync(secondSync, [withoutSecondPractice]);

    expect(await storedSession(1, 'fp2')).toMatchObject({
      status: 'cancelled',
      updatedAt: secondSync,
    });
    expect((await storedSession(1, 'fp1')).status).toBe('scheduled');

    await sync(secondSync, [race(1)]);
    expect((await storedSession(1, 'fp2')).status).toBe('scheduled');
  });

  it('never changes a finished session', async () => {
    await sync(firstSync, [race(1)]);
    await finish((await storedSession(1, 'fp1')).id, new Date('2026-03-06T02:41:00Z'));
    await finish((await storedSession(1, 'fp2')).id, new Date('2026-03-06T06:05:00Z'));
    const before = await storedSessions();
    const withoutSecondPractice: Race = { ...race(1), SecondPractice: undefined };

    await sync(secondSync, [
      { ...withoutSecondPractice, FirstPractice: { date: '2026-03-06', time: '01:00:00Z' } },
    ]);

    expect(await storedSessions()).toEqual(before);
  });

  it('keeps a running session live when its time is corrected', async () => {
    await sync(firstSync, [race(1)]);
    const { id } = await storedSession(1, 'fp1');
    await db.update(sportEvent).set({ status: 'live' }).where(eq(sportEvent.id, id));

    await sync(secondSync, [
      { ...race(1), FirstPractice: { date: '2026-03-06', time: '01:45:00Z' } },
    ]);

    expect(await storedSession(1, 'fp1')).toMatchObject({
      status: 'live',
      startsAt: new Date('2026-03-06T01:45:00Z'),
    });
  });

  it('replaces the weekends of a season renumbered after a cancelled Grand Prix', async () => {
    await sync(firstSync, [race(1), race(2), race(3)]);
    const australia = (await storedSessions()).filter(({ round }) => round === 1);
    const dropped = await storedSession(2, 'sprint');
    await db.insert(notification).values({
      type: 'f1_session_start',
      params: { minutesBefore: 30 },
      dedupeKey: `f1:session:${dropped.id}:30`,
      scheduledFor: new Date(dropped.startsAt.getTime() - 30 * 60_000),
      expiresAt: dropped.startsAt,
      sportEventId: dropped.id,
      createdAt: firstSync,
    });

    // China is cancelled: Japan moves from round 3 to round 2.
    await sync(secondSync, [race(1), { ...race(3), round: '2' }]);

    const sessions = await storedSessions();
    expect(sessions.filter(({ round }) => round === 1)).toEqual(australia);
    expect(
      sessions
        .filter(({ round }) => round !== 1)
        .map(({ round, circuit, type, status: sessionStatus }) => [
          round,
          circuit,
          type,
          sessionStatus,
        ]),
    ).toEqual([
      [2, 'suzuka', 'fp1', 'scheduled'],
      [2, 'suzuka', 'fp2', 'scheduled'],
      [2, 'suzuka', 'fp3', 'scheduled'],
      [2, 'suzuka', 'qualifying', 'scheduled'],
      [2, 'suzuka', 'race', 'scheduled'],
    ]);
    expect(await db.$count(sportEvent)).toBe(10);
    expect(await db.$count(f1Weekend)).toBe(2);
    expect(await db.$count(notification)).toBe(0);
    expect(logged[1]?.fields).toMatchObject({ removedWeekends: 2, changedSessions: 5 });
  });

  it('keeps a dropped weekend in which a session has finished and cancels the rest', async () => {
    await sync(firstSync, [race(1), race(2)]);
    await finish((await storedSession(2, 'fp1')).id, new Date('2026-03-13T04:30:00Z'));

    await sync(secondSync, [race(1)]);

    const china = (await storedSessions()).filter(({ round }) => round === 2);
    expect(china.map(({ type, status: sessionStatus }) => [type, sessionStatus])).toEqual([
      ['fp1', 'finished'],
      ['sprint_qualifying', 'cancelled'],
      ['sprint', 'cancelled'],
      ['qualifying', 'cancelled'],
      ['race', 'cancelled'],
    ]);
  });

  it('stores two rounds at the same circuit', async () => {
    await sync(firstSync, [race(1), { ...race(2), Circuit: race(1).Circuit }]);

    expect(await db.$count(f1Circuit)).toBe(1);
    expect(await db.$count(f1Weekend)).toBe(2);
  });

  it('leaves other seasons alone', async () => {
    await sync(firstSync, [race(1)]);
    const before = await storedSessions();

    await sync(new Date('2027-01-01T04:20:00Z'), [
      { ...race(2), season: '2027', FirstPractice: { date: '2027-03-05', time: '01:30:00Z' } },
    ]);

    expect(requestedPaths[1]).toBe('/ergast/f1/2027/races/?limit=100');
    expect(
      await db.$count(f1Weekend, and(eq(f1Weekend.season, 2027), eq(f1Weekend.round, 2))),
    ).toBe(1);
    const ids = new Set(before.map(({ id }) => id));
    expect((await storedSessions()).filter(({ id }) => ids.has(id))).toEqual(before);
  });

  it('keeps the stored season when the source publishes no calendar', async () => {
    await sync(firstSync, [race(1)]);
    const before = await storedSessions();

    await sync(secondSync, []);

    expect(await storedSessions()).toEqual(before);
    expect(logged[1]).toEqual({
      fields: { season: 2026 },
      message: 'F1 calendar is not published, nothing synced',
    });
  });

  it('fails without touching the stored season when the source is down', async () => {
    await sync(firstSync, [race(1)]);
    const before = await storedSessions();
    status = 503;

    await expect(sync(secondSync, [])).rejects.toThrow(
      'F1 schedule not synced: Unexpected HTTP status 503',
    );

    expect(await storedSessions()).toEqual(before);
  });
});
