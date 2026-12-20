import {
  channels,
  errorResponseSchema,
  notificationSettingsSchema,
  notificationTypes,
  type NotificationPreference,
  type NotificationSettings,
  type NotificationSettingsUpdateRequest,
} from '@projectu/core-schemas';
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import { appSettings, notification, notificationPreference } from '../../db/schema/index.ts';
import { createDispatcher } from './dispatcher.ts';
import { createNotificationSettingsRepository } from './settings.repository.ts';

const database = await createTestDatabase();
const { db } = database;

/** 13:00 in Bratislava, outside the default quiet hours. */
const now = new Date('2026-12-14T12:00:00Z');
const url = '/api/notifications/settings';

/** features/notifications.md "Default routing". */
const seededPreferences: NotificationPreference[] = [
  { type: 'morning_brief', channel: 'web_push', enabled: true },
  { type: 'morning_brief', channel: 'telegram', enabled: true },
  { type: 'deadline_reminder', channel: 'web_push', enabled: true },
  { type: 'deadline_reminder', channel: 'telegram', enabled: true },
  { type: 'football_kickoff', channel: 'web_push', enabled: true },
  { type: 'football_kickoff', channel: 'telegram', enabled: false },
  { type: 'football_result', channel: 'web_push', enabled: false },
  { type: 'football_result', channel: 'telegram', enabled: true },
  { type: 'f1_session_start', channel: 'web_push', enabled: true },
  { type: 'f1_session_start', channel: 'telegram', enabled: false },
  { type: 'f1_result', channel: 'web_push', enabled: false },
  { type: 'f1_result', channel: 'telegram', enabled: true },
  { type: 'budget_limit', channel: 'web_push', enabled: true },
  { type: 'budget_limit', channel: 'telegram', enabled: true },
  { type: 'system', channel: 'web_push', enabled: false },
  { type: 'system', channel: 'telegram', enabled: true },
];
const seeded: NotificationSettings = {
  quietHours: { start: '22:00', end: '07:00' },
  preferences: seededPreferences,
};

/** The seeded matrix with one pair set to another state. */
const seededExcept = (changed: NotificationPreference): NotificationPreference[] =>
  seededPreferences.map((preference) =>
    preference.type === changed.type && preference.channel === changed.channel
      ? changed
      : preference,
  );

let testSessions = createTestSessions();
let app = buildTestApp();
let cookie = '';

/** The first test sees what the migrations seeded; the others start from the same state. */
const restoreSeed = async () => {
  await db.delete(notification);
  await db.delete(notificationPreference);
  await db.insert(notificationPreference).values(seededPreferences);
  await db.update(appSettings).set({ quietHoursStart: '22:00', quietHoursEnd: '07:00' });
};

beforeEach(async () => {
  testSessions = createTestSessions();
  app = buildTestApp({
    sessions: testSessions.sessions,
    notificationSettings: {
      settings: createNotificationSettingsRepository(db),
      clock: () => now,
    },
  });
  cookie = await testSessions.signIn();
});

afterEach(async () => {
  await app.close();
  await restoreSeed();
});

afterAll(async () => {
  await database.drop();
});

const readSettings = async (): Promise<NotificationSettings> => {
  const response = await app.inject({ method: 'GET', url, headers: { cookie } });
  expect(response.statusCode).toBe(200);
  return notificationSettingsSchema.parse(response.json());
};

const patch = (body: object) =>
  app.inject({ method: 'PATCH', url, headers: { cookie, origin: testAppOrigin }, payload: body });

const patched = async (body: NotificationSettingsUpdateRequest): Promise<NotificationSettings> => {
  const response = await patch(body);
  expect(response.statusCode).toBe(200);
  return notificationSettingsSchema.parse(response.json());
};

/** Runs the dispatcher once and returns the channels it sent to. */
const dispatchAt = async (at: Date): Promise<readonly string[]> => {
  const used: string[] = [];
  const recordAs = (name: string) => () => {
    used.push(name);
    return Promise.resolve({ status: 'sent', providerMessageId: null } as const);
  };
  const dispatch = createDispatcher({
    db,
    render: () =>
      Promise.resolve({
        webPush: { title: 'Title', body: 'Text', path: '/' },
        telegram: { title: 'Title', body: 'Text' },
      }),
    channels: { web_push: recordAs('web_push'), telegram: recordAs('telegram') },
    clock: () => at,
  });
  await dispatch({ signal: new AbortController().signal, log: app.log });
  return used;
};

describe('GET /api/notifications/settings', () => {
  it('returns the seeded defaults, every pair in the order of types and channels', async () => {
    const settings = await readSettings();

    expect(settings).toEqual(seeded);
    expect(settings.preferences.map(({ type, channel }) => [type, channel])).toEqual(
      notificationTypes.flatMap((type) => channels.map((channel) => [type, channel])),
    );
  });

  it('reads a pair without a row as disabled', async () => {
    const missing = { type: 'budget_limit', channel: 'telegram' } as const;
    await db
      .delete(notificationPreference)
      .where(
        and(
          eq(notificationPreference.type, missing.type),
          eq(notificationPreference.channel, missing.channel),
        ),
      );

    expect((await readSettings()).preferences).toEqual(
      seededExcept({ ...missing, enabled: false }),
    );
  });

  it('answers 401 without a session', async () => {
    const response = await app.inject({ method: 'GET', url });

    expect(response.statusCode).toBe(401);
  });
});

describe('PATCH /api/notifications/settings', () => {
  it('changes one pair and leaves the other 15 and the quiet hours as they were', async () => {
    const changed = { type: 'football_kickoff', channel: 'telegram', enabled: true } as const;

    const answer = await patched({ preferences: [changed] });

    expect(answer).toEqual({ ...seeded, preferences: seededExcept(changed) });
    expect(await readSettings()).toEqual(answer);
  });

  it('stores a pair that has no row yet', async () => {
    await db.delete(notificationPreference);

    const { preferences } = await patched({
      preferences: [{ type: 'system', channel: 'telegram', enabled: true }],
    });

    expect(preferences.filter(({ enabled }) => enabled)).toEqual([
      { type: 'system', channel: 'telegram', enabled: true },
    ]);
  });

  it.each([
    ['across midnight', { start: '23:30', end: '06:15' }],
    ['within a day', { start: '01:00', end: '06:00' }],
    ['with equal start and end (off)', { start: '00:00', end: '00:00' }],
  ])('stores quiet hours %s and leaves the matrix as it was', async (_case, quietHours) => {
    const answer = await patched({ quietHours });

    expect(answer).toEqual({ ...seeded, quietHours });
    expect(await readSettings()).toEqual(answer);
    const [row] = await db.select().from(appSettings);
    expect(row).toMatchObject({
      quietHoursStart: `${quietHours.start}:00`,
      quietHoursEnd: `${quietHours.end}:00`,
      updatedAt: now,
    });
  });

  it('changes quiet hours and several pairs together', async () => {
    const quietHours = { start: '21:00', end: '08:00' };

    const answer = await patched({
      quietHours,
      preferences: [
        { type: 'morning_brief', channel: 'telegram', enabled: false },
        { type: 'morning_brief', channel: 'web_push', enabled: false },
      ],
    });

    expect(answer).toEqual({
      quietHours,
      preferences: seededPreferences.map((preference) =>
        preference.type === 'morning_brief' ? { ...preference, enabled: false } : preference,
      ),
    });
  });

  it.each<[string, object]>([
    ['an empty body', {}],
    ['a time that does not exist', { quietHours: { start: '24:00', end: '07:00' } }],
    [
      'a bad time next to a valid pair',
      {
        quietHours: { start: '22:00', end: '7:00' },
        preferences: [{ type: 'system', channel: 'web_push', enabled: true }],
      },
    ],
    [
      'the same pair twice next to valid quiet hours',
      {
        quietHours: { start: '20:00', end: '05:00' },
        preferences: [
          { type: 'system', channel: 'web_push', enabled: true },
          { type: 'system', channel: 'web_push', enabled: false },
        ],
      },
    ],
    ['an unknown channel', { preferences: [{ type: 'system', channel: 'email', enabled: true }] }],
  ])('rejects %s with 400 and changes nothing', async (_case, body) => {
    const response = await patch(body);

    expect(response.statusCode).toBe(400);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('validation');
    expect(await readSettings()).toEqual(seeded);
  });

  it('answers 401 without a session and changes nothing', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url,
      headers: { origin: testAppOrigin },
      payload: { quietHours: { start: '00:00', end: '00:00' } },
    });

    expect(response.statusCode).toBe(401);
    expect(await readSettings()).toEqual(seeded);
  });

  it('applies to a notification planned before the change', async () => {
    await db.insert(notification).values({
      type: 'morning_brief',
      dedupeKey: 'brief:2026-12-14',
      params: { localDate: '2026-12-14' },
      scheduledFor: now,
    });

    await patched({
      preferences: [{ type: 'morning_brief', channel: 'web_push', enabled: false }],
    });

    expect(await dispatchAt(now)).toEqual(['telegram']);
  });
});

describe('PATCH with new quiet hours and deferred notifications', () => {
  /** 23:30 in Bratislava; the seeded quiet hours end at 07:00, which is 06:00 UTC. */
  const night = new Date('2026-12-14T22:30:00Z');
  const nextRun = new Date('2026-12-14T22:31:00Z');
  const morning = new Date('2026-12-15T06:00:00Z');

  const insert = async (values: Partial<typeof notification.$inferInsert> = {}) => {
    await db.insert(notification).values({
      type: 'system',
      dedupeKey: 'system:backup:2026-12-14',
      params: { reason: 'backup_failed' },
      scheduledFor: night,
      createdAt: now,
      updatedAt: now,
      ...values,
    });
  };

  const insertDeferred = async (values: Partial<typeof notification.$inferInsert> = {}) => {
    await insert(values);
    expect(await dispatchAt(night)).toEqual([]);
    expect(await stored()).toMatchObject({ status: 'pending', scheduledFor: morning });
  };

  const stored = async () => {
    const [row] = await db.select().from(notification);
    return row;
  };

  it('sends at the next run once quiet hours are switched off', async () => {
    await insertDeferred();

    await patched({ quietHours: { start: '00:00', end: '00:00' } });

    expect(await stored()).toMatchObject({ status: 'pending', scheduledFor: night });
    expect(await dispatchAt(nextRun)).toEqual(['telegram']);
    expect(await stored()).toMatchObject({ status: 'sent', sentAt: nextRun, deferredFrom: null });
  });

  it.each([
    ['an earlier end', '06:00', new Date('2026-12-15T05:00:00Z')],
    ['a later end', '08:00', new Date('2026-12-15T07:00:00Z')],
  ])('defers again to %s', async (_case, end, until) => {
    await insertDeferred();

    await patched({ quietHours: { start: '22:00', end } });

    expect(await dispatchAt(nextRun)).toEqual([]);
    expect(await stored()).toMatchObject({
      status: 'pending',
      scheduledFor: until,
      deferredFrom: night,
    });
    expect(await dispatchAt(until)).toEqual(['telegram']);
  });

  it('expires one that does not last until the new end', async () => {
    await insertDeferred({ expiresAt: new Date('2026-12-15T06:30:00Z') });

    await patched({ quietHours: { start: '22:00', end: '08:00' } });

    expect(await dispatchAt(nextRun)).toEqual([]);
    expect(await stored()).toMatchObject({ status: 'expired', deferredFrom: null });
  });

  it.each<[string, NotificationSettingsUpdateRequest]>([
    [
      'only the matrix changes',
      { preferences: [{ type: 'system', channel: 'web_push', enabled: true }] },
    ],
    ['the same quiet hours are saved again', { quietHours: { start: '22:00', end: '07:00' } }],
  ])('moves nothing when %s', async (_case, changes) => {
    await insertDeferred();
    const before = await stored();

    await patched(changes);

    expect(await stored()).toEqual(before);
  });

  it.each([
    ['a notification that was not deferred', {}],
    ['a planned retry', { attempts: 1, lastError: 'telegram: Bot API answered HTTP 500' }],
  ])('keeps the time of %s', async (_case, values) => {
    await insert({ scheduledFor: morning, ...values });
    const before = await stored();

    await patched({ quietHours: { start: '00:00', end: '00:00' } });

    expect(await stored()).toEqual(before);
  });
});

describe('without the api role', () => {
  it('registers neither route', async () => {
    const worker = buildTestApp({ sessions: testSessions.sessions });

    try {
      for (const method of ['GET', 'PATCH'] as const) {
        const response = await worker.inject({
          method,
          url,
          headers: { cookie, origin: testAppOrigin },
        });
        expect(response.statusCode, method).toBe(404);
      }
    } finally {
      await worker.close();
    }
  });
});
