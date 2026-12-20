import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { competition, notification, sportEvent } from '../../db/schema/index.ts';
import { type DesiredNotification, upsertDesired } from './planner.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

beforeEach(async () => {
  await db.delete(notification);
});

const minute = 60_000;
const now = new Date('2026-12-11T10:00:00Z');
const later = new Date(now.getTime() + 5 * minute);
const kickoff = new Date('2026-12-13T16:30:00Z');
const scope = 'football:kickoff:m1';

const insertMatch = async (externalId: string): Promise<string> => {
  const [premierLeague] = await db.select().from(competition).where(eq(competition.code, 'PL'));
  if (premierLeague === undefined) throw new Error('The PL competition is not seeded');
  const [row] = await db
    .insert(sportEvent)
    .values({
      kind: 'football_match',
      sport: 'football',
      competitionId: premierLeague.id,
      provider: 'football_data',
      externalId,
      startsAt: kickoff,
      endsAt: new Date(kickoff.getTime() + 2 * 60 * minute),
      status: 'scheduled',
      isFollowed: true,
    })
    .returning({ id: sportEvent.id });
  if (row === undefined) throw new Error('Insert returned no sport event');
  return row.id;
};

const matchId = await insertMatch('m1');

const reminder = (minutesBefore: number, start: Date = kickoff): DesiredNotification => ({
  type: 'football_kickoff',
  params: { minutesBefore },
  dedupeKey: `${scope}:${String(minutesBefore)}`,
  scheduledFor: new Date(start.getTime() - minutesBefore * minute),
  expiresAt: start,
  sportEventId: matchId,
});

const rows = () =>
  db
    .select({
      dedupeKey: notification.dedupeKey,
      status: notification.status,
      scheduledFor: notification.scheduledFor,
      expiresAt: notification.expiresAt,
      updatedAt: notification.updatedAt,
    })
    .from(notification)
    .orderBy(asc(notification.dedupeKey));

describe('upsertDesired', () => {
  it('inserts new notifications as pending, created at now', async () => {
    const summary = await upsertDesired({
      db,
      scope,
      desired: [reminder(60), reminder(15)],
      now,
    });

    expect(summary).toEqual({ insert: 2, reschedule: 0, revive: 0, cancel: 0 });
    const stored = await db.select().from(notification).orderBy(asc(notification.dedupeKey));
    expect(stored).toMatchObject([
      {
        type: 'football_kickoff',
        dedupeKey: `${scope}:15`,
        status: 'pending',
        scheduledFor: reminder(15).scheduledFor,
        expiresAt: kickoff,
        sportEventId: matchId,
        params: { minutesBefore: 15 },
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      },
      { dedupeKey: `${scope}:60`, status: 'pending', params: { minutesBefore: 60 } },
    ]);
  });

  it('changes nothing when re-run with the same input', async () => {
    await upsertDesired({ db, scope, desired: [reminder(60), reminder(15)], now });
    const before = await rows();

    const summary = await upsertDesired({
      db,
      scope,
      desired: [reminder(15), reminder(60)],
      now: later,
    });

    expect(summary).toEqual({ insert: 0, reschedule: 0, revive: 0, cancel: 0 });
    expect(await rows()).toEqual(before);
  });

  it('moves pending notifications with the kickoff', async () => {
    await upsertDesired({ db, scope, desired: [reminder(60), reminder(15)], now });
    const moved = new Date(kickoff.getTime() + 2 * 60 * minute);

    const summary = await upsertDesired({
      db,
      scope,
      desired: [reminder(60, moved), reminder(15, moved)],
      now: later,
    });

    expect(summary).toEqual({ insert: 0, reschedule: 2, revive: 0, cancel: 0 });
    expect(await rows()).toEqual([
      {
        dedupeKey: `${scope}:15`,
        status: 'pending',
        scheduledFor: new Date(moved.getTime() - 15 * minute),
        expiresAt: moved,
        updatedAt: later,
      },
      {
        dedupeKey: `${scope}:60`,
        status: 'pending',
        scheduledFor: new Date(moved.getTime() - 60 * minute),
        expiresAt: moved,
        updatedAt: later,
      },
    ]);
  });

  it('moves a pending notification to another sport event', async () => {
    await upsertDesired({ db, scope, desired: [reminder(60)], now });
    const replayId = await insertMatch('m1-replay');

    const summary = await upsertDesired({
      db,
      scope,
      desired: [{ ...reminder(60), sportEventId: replayId }],
      now: later,
    });

    expect(summary).toEqual({ insert: 0, reschedule: 1, revive: 0, cancel: 0 });
    const [moved] = await db.select().from(notification);
    expect(moved).toMatchObject({ sportEventId: replayId, status: 'pending', updatedAt: later });
  });

  it('cancels pending notifications that are no longer desired', async () => {
    await upsertDesired({ db, scope, desired: [reminder(60), reminder(15)], now });

    const summary = await upsertDesired({ db, scope, desired: [reminder(60)], now: later });

    expect(summary).toEqual({ insert: 0, reschedule: 0, revive: 0, cancel: 1 });
    expect(await rows()).toMatchObject([
      { dedupeKey: `${scope}:15`, status: 'cancelled', updatedAt: later },
      { dedupeKey: `${scope}:60`, status: 'pending', updatedAt: now },
    ]);
  });

  it('cancels the whole scope when the event is removed, and only that scope', async () => {
    await upsertDesired({ db, scope, desired: [reminder(60)], now });
    const neighbour = 'football:kickoff:m12';
    await upsertDesired({
      db,
      scope: neighbour,
      desired: [{ ...reminder(60), dedupeKey: `${neighbour}:60` }],
      now,
    });

    await upsertDesired({ db, scope, desired: [], now: later });

    const stored = await rows();
    expect(stored).toHaveLength(2);
    expect(stored).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ dedupeKey: `${scope}:60`, status: 'cancelled' }),
        expect.objectContaining({ dedupeKey: `${neighbour}:60`, status: 'pending' }),
      ]),
    );
  });

  it('revives a cancelled notification with a clean retry history', async () => {
    await upsertDesired({ db, scope, desired: [reminder(60)], now });
    await db.update(notification).set({
      status: 'cancelled',
      deferredFrom: now,
      attempts: 2,
      lastError: 'push endpoint timed out',
    });

    const summary = await upsertDesired({ db, scope, desired: [reminder(60)], now: later });

    expect(summary).toEqual({ insert: 0, reschedule: 0, revive: 1, cancel: 0 });
    const [revived] = await db.select().from(notification);
    expect(revived).toMatchObject({
      status: 'pending',
      deferredFrom: null,
      attempts: 0,
      lastError: null,
      updatedAt: later,
    });
  });

  it.each<{ name: string; desired: readonly DesiredNotification[]; status: string }>([
    { name: 'reschedules', desired: [reminder(60)], status: 'pending' },
    { name: 'cancels', desired: [], status: 'cancelled' },
  ])('forgets the deferral of a notification it $name', async ({ desired, status }) => {
    await upsertDesired({ db, scope, desired: [reminder(60)], now });
    const { scheduledFor } = reminder(60);
    await db.update(notification).set({
      scheduledFor: new Date(scheduledFor.getTime() + 30 * minute),
      deferredFrom: scheduledFor,
    });

    await upsertDesired({ db, scope, desired, now: later });

    const [row] = await db.select().from(notification);
    expect(row).toMatchObject({ status, deferredFrom: null, updatedAt: later });
  });

  it('never touches a sent notification', async () => {
    await upsertDesired({ db, scope, desired: [reminder(60)], now });
    await db.update(notification).set({ status: 'sent', sentAt: now });
    const before = await rows();

    await upsertDesired({
      db,
      scope,
      desired: [reminder(60, new Date(kickoff.getTime() + 60 * minute))],
      now: later,
    });
    await upsertDesired({ db, scope, desired: [], now: later });

    expect(await rows()).toEqual(before);
  });

  it('does not insert a notification that has already expired', async () => {
    const started = new Date(now.getTime() - minute);

    const summary = await upsertDesired({ db, scope, desired: [reminder(60, started)], now });

    expect(summary).toEqual({ insert: 0, reschedule: 0, revive: 0, cancel: 0 });
    expect(await rows()).toEqual([]);
  });

  it('runs concurrent planners of one scope one after the other', async () => {
    const runs = await Promise.all(
      Array.from({ length: 5 }, () => upsertDesired({ db, scope, desired: [reminder(60)], now })),
    );

    expect(runs.map(({ insert }) => insert).sort()).toEqual([0, 0, 0, 0, 1]);
    expect(await rows()).toHaveLength(1);
  });

  it("joins the caller's transaction and rolls back with it", async () => {
    const rollback = new Error('caller failed');

    await expect(
      db.transaction(async (transaction) => {
        await upsertDesired({ db: transaction, scope, desired: [reminder(60)], now });
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect(await rows()).toEqual([]);
  });

  it.each([
    {
      name: 'a key outside the scope',
      desired: [{ ...reminder(60), dedupeKey: 'football:kickoff:m2:60' }],
    },
    { name: 'a key desired twice', desired: [reminder(60), reminder(60)] },
    { name: 'an invalid date', desired: [{ ...reminder(60), scheduledFor: new Date(Number.NaN) }] },
  ])('rejects $name without writing', async ({ desired }) => {
    await expect(upsertDesired({ db, scope, desired, now })).rejects.toThrow(RangeError);

    expect(await rows()).toEqual([]);
  });

  it('rejects params that the params schema does not accept', async () => {
    const tooShortLeadTime = reminder(1);

    await expect(upsertDesired({ db, scope, desired: [tooShortLeadTime], now })).rejects.toThrow(
      /minutesBefore/,
    );
    expect(await rows()).toEqual([]);
  });

  it.each(['', 'football:kickoff:'])('rejects the scope "%s"', async (badScope) => {
    await expect(upsertDesired({ db, scope: badScope, desired: [], now })).rejects.toThrow(
      RangeError,
    );
  });
});
