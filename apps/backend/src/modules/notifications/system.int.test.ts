import { asc } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { botApiErrorReply, sentMessageReply, startFakeBotApi } from '../../../test/bot-api.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { appSettings, dataSourceStatus, notification } from '../../db/schema/index.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createSourceStatus, type DataSource } from '../../integrations/http/source-status.ts';
import { createTelegramClient } from '../../integrations/telegram/client.ts';
import { createTelegramChannel } from './channels/telegram.ts';
import { createDispatcher } from './dispatcher.ts';
import { renderNotification } from './render.ts';
import {
  createSecurityAlertSender,
  createSourceOutageNotifier,
  storeBackupFailureAlert,
} from './system.ts';

const database = await createTestDatabase();
const { db } = database;
const chatId = 987_654_321;
const botApi = await startFakeBotApi(sentMessageReply({ messageId: 42, chatId }));

const minute = 60_000;
const after = (start: Date, minutes: number) => new Date(start.getTime() + minutes * minute);
/** 13:00 in Bratislava, outside the default quiet hours 22:00–07:00. */
const noon = new Date('2026-12-13T12:00:00Z');
/** 23:30 in Bratislava; quiet hours end at 07:00, which is 06:00 UTC. */
const night = new Date('2026-12-13T22:30:00Z');
const morning = new Date('2026-12-14T06:00:00Z');

let now = noon;
/** Errors of the source status only: the dispatcher logs every notification it gives up on. */
let loggedErrors: object[] = [];
const log = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const status = createSourceStatus({
  db,
  clock: () => now,
  log: { ...log, error: (fields) => void loggedErrors.push(fields) },
  notifyOutage: createSourceOutageNotifier(db),
});

/** The seeded routing sends `system` notifications to Telegram only. */
const dispatch = createDispatcher({
  db,
  render: renderNotification,
  channels: {
    telegram: createTelegramChannel({
      client: createTelegramClient({
        fetchJson: createFetchJson({ status, log, clock: () => now }),
        token: '123456:test-Token_value',
        apiUrl: botApi.url,
        limiter: {
          acquire: () => Promise.resolve({ granted: true }),
          pauseFor: () => undefined,
        },
      }),
      chatId,
    }),
  },
  clock: () => now,
});

const tickAt = async (at: Date) => {
  now = at;
  await dispatch({ signal: new AbortController().signal, log });
};

const failTimes = async (source: DataSource, times: number) => {
  for (let failure = 0; failure < times; failure += 1) {
    await status.recordFailure(source, 'Connection failed');
  }
};

const storedNotifications = () =>
  db.select().from(notification).orderBy(asc(notification.dedupeKey));
const storedKeys = async () => (await storedNotifications()).map(({ dedupeKey }) => dedupeKey);

beforeEach(async () => {
  await db.delete(notification);
  await db.delete(dataSourceStatus);
  await db.update(appSettings).set({ timezone: 'Europe/Bratislava' });
  botApi.reset();
  now = noon;
  loggedErrors = [];
});

/** `recordFailure` never rejects, so a broken notifier shows up only in the log. */
afterEach(() => {
  expect(loggedErrors).toEqual([]);
});

afterAll(async () => {
  await botApi.stop();
  await database.drop();
});

describe('alert on a failed backup', () => {
  it('waits for the end of quiet hours, then is sent once', async () => {
    await db.transaction((transaction) => storeBackupFailureAlert({ db: transaction, at: night }));

    await tickAt(night);
    expect(await storedNotifications()).toMatchObject([
      { dedupeKey: 'system:backup:2026-12-13', status: 'pending', scheduledFor: morning },
    ]);
    expect(botApi.received).toEqual([]);

    await tickAt(morning);
    await tickAt(after(morning, 1));
    expect(await storedNotifications()).toMatchObject([{ status: 'sent', sentAt: morning }]);
    expect(botApi.received).toHaveLength(1);
  });
});

describe('alert on a failing source', () => {
  it('creates nothing for two failures in a row', async () => {
    await failTimes('football_data', 2);
    await status.recordSuccess('football_data');
    await failTimes('football_data', 2);

    expect(await storedNotifications()).toEqual([]);
  });

  it('creates one notification with the third failure, due at once for 24 hours', async () => {
    await failTimes('football_data', 3);

    expect(await storedNotifications()).toMatchObject([
      {
        type: 'system',
        dedupeKey: 'system:football_data:2026-12-13',
        status: 'pending',
        params: { reason: 'source_failing', source: 'football_data' },
        scheduledFor: noon,
        expiresAt: after(noon, 24 * 60),
        createdAt: noon,
      },
    ]);
  });

  it('creates no second one on the same day, even after a recovery', async () => {
    await failTimes('football_data', 3);
    await tickAt(noon);
    await failTimes('football_data', 2);
    await status.recordSuccess('football_data');
    await failTimes('football_data', 3);
    await tickAt(after(noon, 1));

    expect(await storedNotifications()).toMatchObject([{ status: 'sent', sentAt: noon }]);
    expect(botApi.received).toHaveLength(1);
  });

  it('creates one when failures are recorded at the same time', async () => {
    await failTimes('football_data', 2);

    await Promise.all(Array.from({ length: 5 }, () => failTimes('football_data', 1)));

    expect(await storedKeys()).toEqual(['system:football_data:2026-12-13']);
  });

  it('creates a new one on the next local day, which starts before the UTC day', async () => {
    now = night;
    await failTimes('football_data', 3);
    now = after(night, 29);
    await failTimes('football_data', 1);
    expect(await storedKeys()).toEqual(['system:football_data:2026-12-13']);

    now = after(night, 30);
    await failTimes('football_data', 1);

    expect(await storedKeys()).toEqual([
      'system:football_data:2026-12-13',
      'system:football_data:2026-12-14',
    ]);
  });

  it('takes the local day from the configured time zone', async () => {
    await db.update(appSettings).set({ timezone: 'Pacific/Auckland' });

    await failTimes('football_data', 3);

    expect(await storedKeys()).toEqual(['system:football_data:2026-12-14']);
  });

  it('alerts on each source independently', async () => {
    await failTimes('football_data', 3);
    await failTimes('openf1', 2);
    expect(await storedKeys()).toEqual(['system:football_data:2026-12-13']);

    await failTimes('openf1', 1);

    expect(await storedKeys()).toEqual([
      'system:football_data:2026-12-13',
      'system:openf1:2026-12-13',
    ]);
  });

  it('leaves a notification deferred by quiet hours at its time', async () => {
    now = night;
    await failTimes('football_data', 3);
    await tickAt(night);
    const [deferred] = await storedNotifications();
    expect(deferred).toMatchObject({ status: 'pending', scheduledFor: morning });

    now = after(night, 10);
    await failTimes('football_data', 1);

    expect(await storedNotifications()).toEqual([deferred]);
  });

  it('does not loop when the alert itself cannot be sent through Telegram', async () => {
    botApi.replyWith(botApiErrorReply({ status: 502, description: 'Bad Gateway' }));
    await failTimes('football_data', 3);

    for (let minutes = 0; minutes <= 60; minutes += 1) {
      await tickAt(after(noon, minutes));
    }

    // One alert about the source and one about Telegram, each with one attempt and 3 retries.
    expect(await storedNotifications()).toMatchObject([
      { dedupeKey: 'system:football_data:2026-12-13', status: 'failed', attempts: 4 },
      { dedupeKey: 'system:telegram:2026-12-13', status: 'failed', attempts: 4 },
    ]);
    expect(botApi.received).toHaveLength(8);
  });
});

describe('alert on a security event', () => {
  const sendAlert = createSecurityAlertSender(db);

  it.each([
    'setup_completed',
    'passkey_added',
    'recovery_code_used',
    'recovery_codes_regenerated',
  ] as const)('creates one notification for %s, due at once and without expiry', async (kind) => {
    await sendAlert({ kind, at: noon });

    expect(await storedNotifications()).toMatchObject([
      {
        type: 'system',
        status: 'pending',
        params: { reason: 'security_event', authEvent: kind },
        scheduledFor: noon,
        expiresAt: null,
        createdAt: noon,
      },
    ]);
    expect(await storedKeys()).toEqual([expect.stringMatching(/^system:security:[0-9a-f-]{36}$/)]);
  });

  it('reports the same event again when it happens twice', async () => {
    await sendAlert({ kind: 'passkey_added', at: noon });
    await sendAlert({ kind: 'passkey_added', at: noon });

    expect(await storedNotifications()).toHaveLength(2);
  });

  it('is sent by the next dispatcher run during quiet hours', async () => {
    await sendAlert({ kind: 'recovery_code_used', at: night });

    await tickAt(after(night, 1));

    expect(await storedNotifications()).toMatchObject([
      { status: 'sent', sentAt: after(night, 1) },
    ]);
    expect(botApi.received).toHaveLength(1);
  });
});
