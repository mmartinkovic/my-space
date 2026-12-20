import { inspect } from 'node:util';
import type { NotificationParams } from '@projectu/core-schemas';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { botApiErrorReply, sentMessageReply, startFakeBotApi } from '../../../test/bot-api.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createPushReceiver, startFakePushService } from '../../../test/push-service.ts';
import {
  dataSourceStatus,
  deadline,
  notification,
  notificationDelivery,
  notificationPreference,
  pushSubscription,
} from '../../db/schema/index.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createSourceStatus, discardSourceOutage } from '../../integrations/http/source-status.ts';
import { createTelegramClient } from '../../integrations/telegram/client.ts';
import { createPushSubscriptionRepository } from '../push/repository.ts';
import { createPushSender } from '../push/sender.ts';
import { generateVapidKeys } from '../push/vapid.ts';
import { createPushChannel } from './channels/push.ts';
import { createTelegramChannel } from './channels/telegram.ts';
import type { DeliveryResult } from './dispatch.repository.ts';
import { createDispatchJob } from './dispatch.job.ts';
import {
  createDispatcher,
  type DispatcherOptions,
  type NotificationContent,
  type NotificationRenderer,
} from './dispatcher.ts';
import { renderNotification } from './render.ts';
import { createNotificationSettingsRepository } from './settings.repository.ts';

const database = await createTestDatabase();
const { db } = database;
const pushService = await startFakePushService();
const chatId = 987_654_321;
const botApi = await startFakeBotApi(sentMessageReply({ messageId: 42, chatId }));
const vapidKeys = await generateVapidKeys();
const subscriptions = createPushSubscriptionRepository(db);

const minute = 60_000;
/** 13:00 in Bratislava, outside the default quiet hours 22:00–07:00. */
const noon = new Date('2026-12-13T12:00:00Z');
const after = (start: Date, minutes: number) => new Date(start.getTime() + minutes * minute);

const endpoint = 'https://web.push.apple.com/QGuQyavXutnMH8jYfMpM';
const receiver = createPushReceiver();

let now = noon;
let logged: { readonly fields: object; readonly text: string }[] = [];
/** Titles the fake Telegram channel got; `renderText` makes the title the notification id. */
let telegramSent: string[] = [];
let telegramReply: DeliveryResult = { status: 'sent', providerMessageId: '42' };

const record = (fields: object, text: string) => {
  logged.push({ fields, text });
};
const log = { info: record, warn: record, error: record };

beforeEach(async () => {
  await db.delete(notification);
  await db.delete(deadline);
  await db.delete(pushSubscription);
  await db.update(notificationPreference).set({ enabled: false });
  await setChannels('deadline_reminder', ['web_push']);
  await subscriptions.upsert({
    endpoint,
    p256dh: receiver.p256dh,
    auth: receiver.auth,
    label: 'iPhone',
    userAgent: null,
  });
  pushService.reset();
  botApi.reset();
  now = noon;
  logged = [];
  telegramSent = [];
  telegramReply = { status: 'sent', providerMessageId: '42' };
});

afterAll(async () => {
  await pushService.stop();
  await botApi.stop();
  await database.drop();
});

const setChannels = async (
  type: 'deadline_reminder' | 'morning_brief' | 'system',
  enabled: readonly ('web_push' | 'telegram')[],
) => {
  for (const channel of enabled) {
    await db
      .insert(notificationPreference)
      .values({ type, channel, enabled: true })
      .onConflictDoUpdate({
        target: [notificationPreference.type, notificationPreference.channel],
        set: { enabled: true },
      });
  }
};

const insertDeadline = async (): Promise<string> => {
  const [row] = await db
    .insert(deadline)
    .values({ title: 'Project handover', dueAt: after(noon, 24 * 60) })
    .returning({ id: deadline.id });
  if (row === undefined) throw new Error('Insert returned no deadline');
  return row.id;
};

/** A deadline reminder by default; it gets a deadline of its own, which the table requires. */
const insert = async (
  values: Partial<typeof notification.$inferInsert> & { readonly dedupeKey: string },
): Promise<string> => {
  const type = values.type ?? 'deadline_reminder';
  const deadlineId = type === 'deadline_reminder' ? await insertDeadline() : null;
  const [row] = await db
    .insert(notification)
    .values({
      type,
      deadlineId,
      params: { offsetDays: 1 },
      scheduledFor: noon,
      createdAt: after(noon, -24 * 60),
      updatedAt: after(noon, -24 * 60),
      ...values,
    })
    .returning({ id: notification.id });
  if (row === undefined) throw new Error('Insert returned no notification');
  return row.id;
};

const renderText: NotificationRenderer = ({ notification: { id }, locale }) =>
  Promise.resolve({
    webPush: { title: id, body: `Text (${locale})`, path: '/school' },
    telegram: { title: id, body: `Telegram text (${locale})` },
  });

const pushChannel = createPushChannel({
  sendPush: createPushSender({
    subscriptions,
    vapid: { ...vapidKeys, subject: 'mailto:owner@example.test' },
    clock: () => now,
    transport: pushService.transport,
  }),
  appOrigin: 'https://app.example.test',
});

const tick = (
  options: Partial<Pick<DispatcherOptions, 'render' | 'channels'>> = {},
  signal = new AbortController().signal,
) =>
  createDispatcher({
    db,
    render: renderText,
    channels: {
      web_push: pushChannel,
      telegram: ({ content }) => {
        telegramSent.push(content.telegram.title);
        return Promise.resolve(telegramReply);
      },
    },
    clock: () => now,
    ...options,
  })({ signal, log });

const tickAt = async (at: Date) => {
  now = at;
  await tick();
};

const stored = async (id: string) => {
  const [row] = await db.select().from(notification).where(eq(notification.id, id));
  if (row === undefined) throw new Error('Notification not found');
  return row;
};

const deliveriesOf = (id: string) =>
  db
    .select({
      channel: notificationDelivery.channel,
      status: notificationDelivery.status,
      providerMessageId: notificationDelivery.providerMessageId,
      error: notificationDelivery.error,
    })
    .from(notificationDelivery)
    .where(eq(notificationDelivery.notificationId, id))
    .orderBy(asc(notificationDelivery.channel));

/** Resolves once that many connections to this database wait for a lock. */
const waitForLockWaiters = (count: number) =>
  vi.waitFor(async () => {
    const { rows } = await db.execute(
      sql`SELECT pid FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    expect(rows).toHaveLength(count);
  });

/** Titles of the pushes received, which are the notification ids. */
const pushedTitles = () =>
  pushService.received.map(({ body }) => {
    const [, title] = /"title":"([^"]+)"/.exec(receiver.decrypt(body)) ?? [];
    return title;
  });

describe('sending', () => {
  it('sends a due notification to its enabled channels and records both', async () => {
    await setChannels('deadline_reminder', ['telegram']);
    const id = await insert({ dedupeKey: 'deadline:1:1', expiresAt: after(noon, 60) });

    await tick();

    expect(await stored(id)).toMatchObject({ status: 'sent', sentAt: noon, attempts: 1 });
    expect(await deliveriesOf(id)).toEqual([
      { channel: 'web_push', status: 'sent', providerMessageId: null, error: null },
      { channel: 'telegram', status: 'sent', providerMessageId: '42', error: null },
    ]);
    const [push] = pushService.received;
    expect(push?.headers.ttl).toBe('3600');
    expect(JSON.parse(receiver.decrypt(push?.body ?? Buffer.alloc(0)))).toMatchObject({
      notification: {
        title: id,
        body: 'Text (sk)',
        navigate: 'https://app.example.test/school',
      },
    });
  });

  it('leaves a notification alone until it is due', async () => {
    const id = await insert({ dedupeKey: 'deadline:1:1', scheduledFor: after(noon, 1) });

    await tick();
    expect(await stored(id)).toMatchObject({ status: 'pending', attempts: 0 });

    await tickAt(after(noon, 1));
    expect(await stored(id)).toMatchObject({ status: 'sent' });
    expect(pushedTitles()).toEqual([id]);
  });

  it('sends nothing for a type without an enabled channel and closes it', async () => {
    const id = await insert({
      dedupeKey: 'brief:2026-12-13',
      type: 'morning_brief',
      params: { localDate: '2026-12-13' },
    });

    await tick();

    expect(await stored(id)).toMatchObject({ status: 'expired', attempts: 0 });
    expect(await deliveriesOf(id)).toEqual([]);
  });

  it('claims at most 20 notifications per tick, oldest first', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 21; index += 1) {
      ids.push(
        await insert({
          dedupeKey: `deadline:${String(index)}:1`,
          scheduledFor: after(noon, index - 30),
        }),
      );
    }

    await tick();
    expect(pushedTitles()).toEqual(ids.slice(0, 20));

    await tick();
    expect(pushedTitles()).toEqual(ids);
  });
});

describe('no double send', () => {
  it('sends once when the process died between the claim and the delivery insert', async () => {
    const id = await insert({ dedupeKey: 'deadline:1:1' });
    const claimed = Promise.withResolvers<undefined>();
    // This dispatcher has committed its claim and never comes back from rendering.
    void tick({
      render: () => {
        claimed.resolve(undefined);
        return new Promise(() => undefined);
      },
    });
    await claimed.promise;
    expect(await stored(id)).toMatchObject({ status: 'sending', attempts: 1 });

    await tickAt(after(noon, 9));
    expect(pushService.received).toEqual([]);

    await tickAt(after(noon, 10));
    await tickAt(after(noon, 11));
    await tickAt(after(noon, 30));

    expect(pushedTitles()).toEqual([id]);
    expect(await stored(id)).toMatchObject({ status: 'sent', attempts: 2 });
    expect(logged).toContainEqual({
      fields: { notificationId: id, type: 'deadline_reminder', attempts: 1 },
      text: 'resuming interrupted notification',
    });
  });

  it('resumes only the channels that have not delivered yet', async () => {
    await setChannels('deadline_reminder', ['telegram']);
    const id = await insert({
      dedupeKey: 'deadline:1:1',
      status: 'sending',
      attempts: 1,
      updatedAt: after(noon, -10),
    });
    await db
      .insert(notificationDelivery)
      .values({ notificationId: id, channel: 'web_push', status: 'sent' });

    await tick();

    expect(pushService.received).toEqual([]);
    expect(telegramSent).toEqual([id]);
    expect(await stored(id)).toMatchObject({ status: 'sent' });
  });

  it('sends each notification once when ticks overlap', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      ids.push(await insert({ dedupeKey: `deadline:${String(index)}:1` }));
    }

    await Promise.all([tick(), tick(), tick()]);

    expect(pushedTitles().toSorted()).toEqual(ids.toSorted());
  });

  it('gives up on a notification whose every attempt was interrupted', async () => {
    const id = await insert({
      dedupeKey: 'deadline:1:1',
      status: 'sending',
      attempts: 4,
      updatedAt: after(noon, -10),
    });

    await tick();

    expect(await stored(id)).toMatchObject({
      status: 'failed',
      lastError: 'Interrupted while sending',
    });
    expect(pushService.received).toEqual([]);
  });

  it('gives claimed notifications back when it is stopped', async () => {
    const first = await insert({ dedupeKey: 'deadline:1:1', scheduledFor: after(noon, -2) });
    const second = await insert({ dedupeKey: 'deadline:2:1', scheduledFor: after(noon, -1) });
    const controller = new AbortController();

    await tick(
      {
        render: (input) => {
          controller.abort();
          return renderText(input);
        },
      },
      controller.signal,
    );

    expect(await stored(first)).toMatchObject({ status: 'sent' });
    expect(await stored(second)).toMatchObject({ status: 'pending', attempts: 0 });

    await tick();
    expect(pushedTitles()).toEqual([first, second]);
  });
});

describe('quiet hours and expiry', () => {
  /** 23:30 in Bratislava; quiet hours end at 07:00, which is 06:00 UTC. */
  const night = new Date('2026-12-13T22:30:00Z');
  const morning = new Date('2026-12-14T06:00:00Z');

  it('defers to the end of quiet hours and sends then', async () => {
    const id = await insert({ dedupeKey: 'deadline:1:1', scheduledFor: night });

    await tickAt(night);
    expect(await stored(id)).toMatchObject({
      status: 'pending',
      scheduledFor: morning,
      deferredFrom: night,
      attempts: 0,
    });

    await tickAt(after(morning, -1));
    expect(pushService.received).toEqual([]);

    await tickAt(morning);
    expect(await stored(id)).toMatchObject({
      status: 'sent',
      sentAt: morning,
      deferredFrom: null,
    });
    expect(pushedTitles()).toEqual([id]);
  });

  it('keeps the first original time when it defers again', async () => {
    const firstDue = after(night, -60);
    const id = await insert({
      dedupeKey: 'deadline:1:1',
      scheduledFor: night,
      deferredFrom: firstDue,
    });

    await tickAt(night);

    expect(await stored(id)).toMatchObject({ scheduledFor: morning, deferredFrom: firstDue });
  });

  it('plans a retry of a deferred notification without the original time', async () => {
    pushService.replyTo(endpoint, { status: 500 });
    const id = await insert({
      dedupeKey: 'deadline:1:1',
      scheduledFor: morning,
      deferredFrom: night,
    });

    await tickAt(morning);

    expect(await stored(id)).toMatchObject({
      status: 'pending',
      scheduledFor: after(morning, 1),
      deferredFrom: null,
      attempts: 1,
    });
  });

  it('lets no change of the quiet hours miss a deferral in progress', async () => {
    const id = await insert({ dedupeKey: 'deadline:1:1', scheduledFor: night });
    now = night;
    const settings = createNotificationSettingsRepository(db);
    const { quietHours: seeded } = await settings.read();
    const locked = Promise.withResolvers<undefined>();
    const unlock = Promise.withResolvers<undefined>();
    // Holds the dispatcher after it has read the settings, when it reads the channels.
    const blocking = db.transaction(async (transaction) => {
      await transaction.execute(sql`LOCK TABLE ${notificationPreference}`);
      locked.resolve(undefined);
      await unlock.promise;
    });
    await locked.promise;

    try {
      const dispatching = tick();
      await waitForLockWaiters(1);
      const updating = settings.update({
        changes: { quietHours: { start: '22:00', end: '06:00' } },
        now: night,
      });
      await waitForLockWaiters(2);
      unlock.resolve(undefined);
      await Promise.all([blocking, dispatching, updating]);

      expect(await stored(id)).toMatchObject({ scheduledFor: night, deferredFrom: night });
    } finally {
      unlock.resolve(undefined);
      await settings.update({ changes: { quietHours: seeded }, now: night });
    }
  });

  it('sends an exempt type during quiet hours', async () => {
    await setChannels('morning_brief', ['web_push']);
    const id = await insert({
      dedupeKey: 'brief:2026-12-13',
      type: 'morning_brief',
      params: { localDate: '2026-12-13' },
      scheduledFor: night,
    });

    await tickAt(night);

    expect(await stored(id)).toMatchObject({ status: 'sent' });
  });

  it.each([
    { name: 'expired while the server was down', at: noon, expiresAt: after(noon, -1) },
    { name: 'expires right now', at: noon, expiresAt: noon },
    { name: 'expires during quiet hours', at: night, expiresAt: after(night, 15) },
  ])('never sends a notification that $name', async ({ at, expiresAt }) => {
    const id = await insert({
      dedupeKey: 'deadline:1:1',
      scheduledFor: after(at, -60),
      expiresAt,
    });

    await tickAt(at);
    await tickAt(after(morning, 60));

    expect(await stored(id)).toMatchObject({ status: 'expired', sentAt: null });
    expect(await deliveriesOf(id)).toEqual([]);
    expect(pushService.received).toEqual([]);
  });
});

describe('failures', () => {
  it('retries after 1, 5 and 15 minutes, then fails', async () => {
    pushService.replyTo(endpoint, { status: 500 });
    const id = await insert({ dedupeKey: 'deadline:1:1' });
    const lastError = 'web_push: Push service answered HTTP 500';

    await tick();
    expect(await stored(id)).toMatchObject({
      status: 'pending',
      scheduledFor: after(noon, 1),
      attempts: 1,
      lastError,
    });
    await tickAt(after(noon, 1));
    expect(await stored(id)).toMatchObject({ scheduledFor: after(noon, 6), attempts: 2 });
    await tickAt(after(noon, 6));
    expect(await stored(id)).toMatchObject({ scheduledFor: after(noon, 21), attempts: 3 });
    await tickAt(after(noon, 21));
    await tickAt(after(noon, 60));

    expect(await stored(id)).toMatchObject({ status: 'failed', attempts: 4, lastError });
    expect(pushService.received).toHaveLength(4);
    expect(await deliveriesOf(id)).toEqual([
      {
        channel: 'web_push',
        status: 'failed',
        providerMessageId: null,
        error: 'Push service answered HTTP 500',
      },
    ]);
  });

  it('records the delivery when a retry gets through', async () => {
    pushService.replyTo(endpoint, { status: 500 });
    const id = await insert({ dedupeKey: 'deadline:1:1' });
    await tick();

    pushService.reset();
    await tickAt(after(noon, 1));

    expect(await stored(id)).toMatchObject({ status: 'sent', attempts: 2 });
    expect(await deliveriesOf(id)).toEqual([
      { channel: 'web_push', status: 'sent', providerMessageId: null, error: null },
    ]);
  });

  it('fails at once when the retry would come after the expiry', async () => {
    pushService.replyTo(endpoint, { status: 500 });
    const id = await insert({ dedupeKey: 'deadline:1:1', expiresAt: after(noon, 1) });

    await tick();

    expect(await stored(id)).toMatchObject({ status: 'failed', attempts: 1 });
  });

  it('counts as sent when one of two channels delivers, without a retry', async () => {
    await setChannels('deadline_reminder', ['telegram']);
    telegramReply = { status: 'failed', error: 'Bot API answered HTTP 403' };
    const id = await insert({ dedupeKey: 'deadline:1:1' });

    await tick();
    await tickAt(after(noon, 30));

    expect(await stored(id)).toMatchObject({ status: 'sent', attempts: 1 });
    expect(await deliveriesOf(id)).toMatchObject([
      { channel: 'web_push', status: 'sent' },
      { channel: 'telegram', status: 'failed', error: 'Bot API answered HTTP 403' },
    ]);
    expect(telegramSent).toEqual([id]);
  });

  it.each<{
    name: string;
    options: Partial<Pick<DispatcherOptions, 'render' | 'channels'>>;
    lastError: string;
  }>([
    {
      name: 'a channel that is not configured',
      options: { channels: {} },
      lastError: 'web_push: Channel is not configured',
    },
    {
      name: 'a channel that throws',
      options: { channels: { web_push: () => Promise.reject(new Error('secret detail')) } },
      lastError: 'web_push: Channel failed unexpectedly',
    },
    {
      name: 'a renderer that throws',
      options: { render: () => Promise.reject(new Error('secret detail')) },
      lastError: 'Rendering failed',
    },
    {
      name: 'a type nothing renders',
      options: { render: renderNotification },
      lastError: 'No renderer for "deadline_reminder"',
    },
  ])('retries after $name', async ({ options, lastError }) => {
    const id = await insert({ dedupeKey: 'deadline:1:1' });

    await tick(options);

    expect(await stored(id)).toMatchObject({ status: 'pending', attempts: 1, lastError });
  });

  it('fails a notification with broken params and still sends the others', async () => {
    const broken = await insert({
      dedupeKey: 'deadline:1:1',
      params: { offsetDays: 'tomorrow' },
      scheduledFor: after(noon, -1),
    });
    const intact = await insert({ dedupeKey: 'deadline:2:1' });

    await tick();

    expect(await stored(broken)).toMatchObject({
      status: 'failed',
      lastError: 'Invalid notification params',
    });
    expect(pushedTitles()).toEqual([intact]);
  });
});

describe('Telegram channel', () => {
  const botToken = '123456:test-Token_value';

  /** A real client against the given Bot API; pauses have their own tests (limiter.test.ts). */
  const telegramChannelTo = (apiUrl: URL) =>
    createTelegramChannel({
      client: createTelegramClient({
        fetchJson: createFetchJson({
          status: createSourceStatus({
            db,
            clock: () => now,
            log,
            notifyOutage: discardSourceOutage,
          }),
          log,
          clock: () => now,
        }),
        token: botToken,
        apiUrl,
        limiter: {
          acquire: () => Promise.resolve({ granted: true }),
          pauseFor: () => undefined,
        },
      }),
      chatId,
    });
  const channels = { web_push: pushChannel, telegram: telegramChannelTo(botApi.url) };

  const enableOnlyTelegram = async () => {
    await db.update(notificationPreference).set({ enabled: false });
    await setChannels('deadline_reminder', ['telegram']);
  };

  it('sends the message and records its id', async () => {
    await enableOnlyTelegram();
    const id = await insert({ dedupeKey: 'deadline:1:1' });

    await tick({ channels });

    expect(botApi.received).toEqual([
      {
        path: `/bot${botToken}/sendMessage`,
        body: {
          chat_id: chatId,
          text: `<b>${id}</b>\nTelegram text (sk)`,
          parse_mode: 'HTML',
        },
      },
    ]);
    expect(await stored(id)).toMatchObject({ status: 'sent', attempts: 1 });
    expect(await deliveriesOf(id)).toEqual([
      { channel: 'telegram', status: 'sent', providerMessageId: '42', error: null },
    ]);
  });

  it.each([
    {
      reply: botApiErrorReply({
        status: 429,
        description: 'Too Many Requests: retry after 5',
        retryAfterSeconds: 5,
      }),
      error: 'Rate limited, retry in 5 s',
    },
    {
      reply: botApiErrorReply({ status: 502, description: 'Bad Gateway' }),
      error: 'Unexpected HTTP status 502',
    },
  ])('records "$error" as failed and retries it', async ({ reply, error }) => {
    await enableOnlyTelegram();
    botApi.replyWith(reply);
    const id = await insert({ dedupeKey: 'deadline:1:1' });

    await tick({ channels });

    expect(await stored(id)).toMatchObject({
      status: 'pending',
      scheduledFor: after(noon, 1),
      lastError: `telegram: ${error}`,
    });
    expect(await deliveriesOf(id)).toEqual([
      { channel: 'telegram', status: 'failed', providerMessageId: null, error },
    ]);

    botApi.reset();
    now = after(noon, 1);
    await tick({ channels });
    now = after(noon, 30);
    await tick({ channels });

    expect(botApi.received).toHaveLength(1);
    expect(await stored(id)).toMatchObject({ status: 'sent', attempts: 2 });
    expect(await deliveriesOf(id)).toEqual([
      { channel: 'telegram', status: 'sent', providerMessageId: '42', error: null },
    ]);
  });

  it('is not used again after it has delivered', async () => {
    await setChannels('deadline_reminder', ['telegram']);
    const id = await insert({
      dedupeKey: 'deadline:1:1',
      status: 'sending',
      attempts: 1,
      updatedAt: after(noon, -10),
    });
    await db.insert(notificationDelivery).values({
      notificationId: id,
      channel: 'telegram',
      status: 'sent',
      providerMessageId: '41',
    });

    await tick({ channels });

    expect(botApi.received).toEqual([]);
    expect(pushedTitles()).toEqual([id]);
    expect(await deliveriesOf(id)).toMatchObject([
      { channel: 'web_push', status: 'sent' },
      { channel: 'telegram', status: 'sent', providerMessageId: '41' },
    ]);
  });

  it('keeps the token out of the logs and the database', async () => {
    await enableOnlyTelegram();
    botApi.replyWith(botApiErrorReply({ status: 401, description: 'Unauthorized' }));
    const rejected = await insert({ dedupeKey: 'deadline:1:1' });
    await tick({ channels });

    const closedServer = await startFakeBotApi(sentMessageReply({ messageId: 1, chatId }));
    await closedServer.stop();
    const unreachable = await insert({ dedupeKey: 'deadline:2:1' });
    await tick({ channels: { telegram: telegramChannelTo(closedServer.url) } });

    expect((await stored(rejected)).lastError).toBe('telegram: Unexpected HTTP status 401');
    expect((await stored(unreachable)).lastError).toBe('telegram: Connection failed');
    const sources = await db.select().from(dataSourceStatus);
    expect(sources).toMatchObject([{ source: 'telegram', lastError: 'Connection failed' }]);
    expect(logged.length).toBeGreaterThan(0);
    expect(inspect([logged, sources], { depth: null })).not.toContain(botToken);
  });
});

describe('system notifications', () => {
  /** 23:30 in Bratislava; quiet hours end at 07:00, which is 06:00 UTC. */
  const night = new Date('2026-12-13T22:30:00Z');
  const morning = new Date('2026-12-14T06:00:00Z');

  let telegramContent: NotificationContent['telegram'][] = [];
  const tickSystem = async (at: Date) => {
    now = at;
    await tick({
      render: renderNotification,
      channels: {
        web_push: pushChannel,
        telegram: ({ content }) => {
          telegramContent.push(content.telegram);
          return Promise.resolve(telegramReply);
        },
      },
    });
  };

  beforeEach(async () => {
    telegramContent = [];
    await setChannels('system', ['web_push', 'telegram']);
  });

  /** The push as the fake push service received it. */
  const pushedNotifications = () =>
    pushService.received.map(({ body }) => {
      const json: unknown = JSON.parse(receiver.decrypt(body));
      return json;
    });

  const insertSystem = ({
    params,
    dedupeKey,
    scheduledFor,
  }: {
    readonly params: Extract<NotificationParams, { type: 'system' }>['params'];
    readonly dedupeKey: string;
    readonly scheduledFor: Date;
  }) => insert({ dedupeKey, type: 'system', params, scheduledFor });

  it('sends the rendered texts through both channels', async () => {
    const id = await insertSystem({
      params: { reason: 'source_failing', source: 'football_data' },
      dedupeKey: 'system:football_data:2026-12-13',
      scheduledFor: noon,
    });

    await tickSystem(noon);

    const body = 'football-data.org opakovane zlyháva. Podrobnosti sú na stránke Systém.';
    expect(await stored(id)).toMatchObject({ status: 'sent', attempts: 1 });
    expect(await deliveriesOf(id)).toMatchObject([
      { channel: 'web_push', status: 'sent' },
      { channel: 'telegram', status: 'sent' },
    ]);
    expect(telegramContent).toStrictEqual([{ title: 'Zdroj dát nefunguje', body }]);
    expect(pushedNotifications()).toMatchObject([
      {
        notification: {
          title: 'Zdroj dát nefunguje',
          body,
          navigate: 'https://app.example.test/system',
        },
      },
    ]);
  });

  it('sends a security event at once inside quiet hours', async () => {
    const id = await insertSystem({
      params: { reason: 'security_event', authEvent: 'login_failed' },
      dedupeKey: 'system:security:1',
      scheduledFor: night,
    });

    await tickSystem(night);

    expect(await stored(id)).toMatchObject({ status: 'sent', sentAt: night });
    expect(telegramContent).toMatchObject([{ title: 'Bezpečnostná udalosť' }]);
    expect(pushedNotifications()).toMatchObject([
      { notification: { navigate: 'https://app.example.test/settings/security' } },
    ]);
  });

  it('sends a failing source only after quiet hours end', async () => {
    const id = await insertSystem({
      params: { reason: 'source_failing', source: 'openf1' },
      dedupeKey: 'system:openf1:2026-12-13',
      scheduledFor: night,
    });

    await tickSystem(night);
    expect(await stored(id)).toMatchObject({ status: 'pending', scheduledFor: morning });
    expect(telegramContent).toEqual([]);

    await tickSystem(morning);
    expect(await stored(id)).toMatchObject({ status: 'sent', sentAt: morning });
    expect(telegramContent).toMatchObject([{ title: 'Zdroj dát nefunguje' }]);
  });
});

describe('notifications.dispatch', () => {
  it('runs every minute, without pg-boss retries, and dispatches', async () => {
    const id = await insert({ dedupeKey: 'deadline:1:1' });
    const job = createDispatchJob({
      dispatch: createDispatcher({
        db,
        render: renderText,
        channels: { web_push: pushChannel },
        clock: () => now,
      }),
      log,
    });

    expect(job).toMatchObject({
      name: 'notifications.dispatch',
      cronUtc: '* * * * *',
      queue: { retryLimit: 0, expireInSeconds: 300 },
    });
    await job.handler({ jobId: 'test', data: null, signal: new AbortController().signal });

    expect(await stored(id)).toMatchObject({ status: 'sent' });
  });
});
