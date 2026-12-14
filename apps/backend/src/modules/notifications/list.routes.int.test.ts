import { errorResponseSchema, notificationListResponseSchema } from '@projectu/core-schemas';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import {
  competition,
  footballMatch,
  notification,
  notificationDelivery,
  sportEvent,
  team,
} from '../../db/schema/index.ts';
import { createNotificationListReader } from './list.repository.ts';
import { notificationListLimit } from './list.routes.ts';

const database = await createTestDatabase();
const { db } = database;

const start = new Date('2026-12-14T12:00:00Z');
const at = (offsetMinutes: number) => new Date(start.getTime() + offsetMinutes * 60_000);

const testSessions = createTestSessions();
const createApp = () =>
  buildTestApp({
    sessions: testSessions.sessions,
    notificationList: { notifications: createNotificationListReader(db) },
  });

let app = createApp();

beforeEach(async () => {
  await db.delete(notification);
  app = createApp();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

type NewNotification = typeof notification.$inferInsert;

/** A pending morning brief by default: that type needs no event or deadline. */
const newNotification = (
  values: Partial<NewNotification> & Pick<NewNotification, 'dedupeKey'>,
): NewNotification => ({
  type: 'morning_brief',
  params: { localDate: '2026-12-14' },
  scheduledFor: start,
  createdAt: at(-24 * 60),
  updatedAt: at(-24 * 60),
  ...values,
});

const insert = async (...values: Parameters<typeof newNotification>): Promise<string> => {
  const [row] = await db
    .insert(notification)
    .values(newNotification(...values))
    .returning({ id: notification.id });
  if (row === undefined) throw new Error('Insert returned no notification');
  return row.id;
};

const getList = (cookie?: string) =>
  app.inject({
    method: 'GET',
    url: '/api/notifications',
    headers: cookie === undefined ? {} : { cookie },
  });

const readList = async () => {
  const response = await getList(await testSessions.signIn());
  expect(response.statusCode).toBe(200);
  return notificationListResponseSchema.parse(response.json());
};

const idsOf = (items: readonly { readonly id: string }[]) => items.map(({ id }) => id);

describe('GET /api/notifications', () => {
  it('answers two empty lists when nothing was planned', async () => {
    expect(await readList()).toEqual({ upcoming: [], recent: [] });
  });

  it('lists waiting notifications soonest first and finished ones by their latest change', async () => {
    const tomorrow = await insert({ dedupeKey: 'tomorrow', scheduledFor: at(24 * 60) });
    const soon = await insert({ dedupeKey: 'soon', scheduledFor: at(10) });
    const sending = await insert({ dedupeKey: 'sending', status: 'sending', updatedAt: start });
    // The order of the changes is not the order of creation or of the planned times.
    const failed = await insert({
      dedupeKey: 'failed',
      status: 'failed',
      createdAt: at(-60),
      scheduledFor: at(-30),
      updatedAt: at(-40),
    });
    const sent = await insert({
      dedupeKey: 'sent',
      status: 'sent',
      scheduledFor: at(-50),
      sentAt: at(-5),
      updatedAt: at(-5),
    });
    const expired = await insert({ dedupeKey: 'expired', status: 'expired', updatedAt: at(-20) });
    const cancelled = await insert({
      dedupeKey: 'cancelled',
      status: 'cancelled',
      scheduledFor: at(48 * 60),
      updatedAt: at(-10),
    });

    const { upcoming, recent } = await readList();

    expect(idsOf(upcoming)).toEqual([sending, soon, tomorrow]);
    expect(upcoming.map(({ status }) => status)).toEqual(['sending', 'pending', 'pending']);
    expect(idsOf(recent)).toEqual([sent, cancelled, expired, failed]);
    expect(recent.map(({ status }) => status)).toEqual(['sent', 'cancelled', 'expired', 'failed']);
  });

  it(`returns at most ${String(notificationListLimit)} notifications in each list`, async () => {
    const total = notificationListLimit + 5;
    const indexes = Array.from({ length: total }, (_, index) => index);
    await db.insert(notification).values([
      ...indexes.map((index) =>
        newNotification({ dedupeKey: `pending:${String(index)}`, scheduledFor: at(index) }),
      ),
      ...indexes.map((index) =>
        newNotification({
          dedupeKey: `expired:${String(index)}`,
          status: 'expired',
          scheduledFor: at(-index),
          updatedAt: at(index),
        }),
      ),
    ]);

    const { upcoming, recent } = await readList();

    expect(upcoming.map(({ scheduledFor }) => scheduledFor)).toEqual(
      indexes.slice(0, notificationListLimit).map((index) => at(index).toISOString()),
    );
    expect(recent.map(({ scheduledFor }) => scheduledFor)).toEqual(
      indexes
        .toReversed()
        .slice(0, notificationListLimit)
        .map((index) => at(-index).toISOString()),
    );
  });

  it('shows the deliveries of each notification: two channels, one, none', async () => {
    const both = await insert({
      dedupeKey: 'both',
      status: 'sent',
      expiresAt: at(60),
      sentAt: at(2),
      updatedAt: at(2),
    });
    const retried = await insert({
      dedupeKey: 'retried',
      scheduledFor: at(5),
      attempts: 1,
      lastError: 'web_push: No push subscription',
    });
    const untried = await insert({ dedupeKey: 'untried', scheduledFor: at(30) });
    await db.insert(notificationDelivery).values([
      {
        notificationId: both,
        channel: 'telegram',
        status: 'sent',
        providerMessageId: '4242',
        attemptedAt: at(2),
      },
      {
        notificationId: both,
        channel: 'web_push',
        status: 'failed',
        error: 'No push subscription',
        attemptedAt: at(1),
      },
      {
        notificationId: retried,
        channel: 'web_push',
        status: 'failed',
        error: 'No push subscription',
        attemptedAt: at(4),
      },
    ]);

    expect(await readList()).toEqual({
      upcoming: [
        {
          id: retried,
          type: 'morning_brief',
          status: 'pending',
          scheduledFor: at(5).toISOString(),
          expiresAt: null,
          sentAt: null,
          lastError: 'web_push: No push subscription',
          deliveries: [
            {
              channel: 'web_push',
              status: 'failed',
              error: 'No push subscription',
              attemptedAt: at(4).toISOString(),
            },
          ],
        },
        {
          id: untried,
          type: 'morning_brief',
          status: 'pending',
          scheduledFor: at(30).toISOString(),
          expiresAt: null,
          sentAt: null,
          lastError: null,
          deliveries: [],
        },
      ],
      recent: [
        {
          id: both,
          type: 'morning_brief',
          status: 'sent',
          scheduledFor: start.toISOString(),
          expiresAt: at(60).toISOString(),
          sentAt: at(2).toISOString(),
          lastError: null,
          deliveries: [
            {
              channel: 'web_push',
              status: 'failed',
              error: 'No push subscription',
              attemptedAt: at(1).toISOString(),
            },
            {
              channel: 'telegram',
              status: 'sent',
              error: null,
              attemptedAt: at(2).toISOString(),
            },
          ],
        },
      ],
    });
  });

  it('says nothing about the match of a football result', async () => {
    const matchId = await insertFinishedMatch();
    const id = await insert({
      dedupeKey: 'football:result:spoiler-match',
      type: 'football_result',
      params: {},
      sportEventId: matchId,
      status: 'sent',
      sentAt: at(1),
      updatedAt: at(1),
    });

    const response = await getList(await testSessions.signIn());

    // The raw body: parsing it with the schema would drop a field that should not be there.
    expect(response.json()).toEqual({
      upcoming: [],
      recent: [
        {
          id,
          type: 'football_result',
          status: 'sent',
          scheduledFor: start.toISOString(),
          expiresAt: null,
          sentAt: at(1).toISOString(),
          lastError: null,
          deliveries: [],
        },
      ],
    });
  });

  it('requires a full session', async () => {
    expect((await getList()).statusCode).toBe(401);

    const refused = await getList(await testSessions.signIn('recovery'));
    expect(refused.statusCode).toBe(403);
    expect(errorResponseSchema.parse(refused.json()).error.code).toBe('recovery-session');
  });
});

const insertFinishedMatch = async (): Promise<string> => {
  const [premierLeague] = await db.select().from(competition).where(eq(competition.code, 'PL'));
  if (premierLeague === undefined) throw new Error('The PL competition is not seeded');
  const [home, away] = await db
    .insert(team)
    .values([
      {
        provider: 'football_data',
        externalId: 't1',
        name: 'Home FC',
        shortName: 'Home',
        tla: 'HOM',
      },
      {
        provider: 'football_data',
        externalId: 't2',
        name: 'Away FC',
        shortName: 'Away',
        tla: 'AWY',
      },
    ])
    .returning({ id: team.id });
  const [event] = await db
    .insert(sportEvent)
    .values({
      kind: 'football_match',
      sport: 'football',
      competitionId: premierLeague.id,
      provider: 'football_data',
      externalId: 'spoiler-match',
      startsAt: at(-120),
      endsAt: start,
      status: 'finished',
      finishedAt: start,
      isFollowed: true,
    })
    .returning({ id: sportEvent.id });
  if (home === undefined || away === undefined || event === undefined) {
    throw new Error('Insert returned no row');
  }
  await db.insert(footballMatch).values({
    eventId: event.id,
    homeTeamId: home.id,
    awayTeamId: away.id,
    season: 2026,
    matchday: 16,
    stage: 'REGULAR_SEASON',
    homeScore: 2,
    awayScore: 1,
    scoreDuration: 'REGULAR',
    isBigMatch: false,
  });
  return event.id;
};
