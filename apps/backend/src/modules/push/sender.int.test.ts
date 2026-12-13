import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { createPushReceiver, startFakePushService } from '../../../test/push-service.ts';
import { pushSubscription } from '../../db/schema/index.ts';
import { createPushSubscriptionRepository } from './repository.ts';
import { createPushSender, type PushMessage, type PushTransport } from './sender.ts';
import { generateVapidKeys, type VapidKeys } from './vapid.ts';

const database = await createTestDatabase();
const { db } = database;
const pushService = await startFakePushService();
const subscriptions = createPushSubscriptionRepository(db);

const subject = 'mailto:owner@example.test';
const appleEndpoint = 'https://web.push.apple.com/QGuQyavXutnMH8jYfMpM';
const fcmEndpoint = 'https://fcm.googleapis.com/fcm/send/dpH5lCsTSSM:APA91bHq';
const startedAt = new Date('2026-12-13T12:00:00.000Z');
const hourMs = 60 * 60 * 1_000;

let vapidKeys: VapidKeys = { publicKey: '', privateKey: '' };
let now = startedAt;
let logged: { readonly level: string; readonly fields: object; readonly text: string }[] = [];

const record = (level: string) => (fields: object, text: string) => {
  logged.push({ level, fields, text });
};
const log = { info: record('info'), warn: record('warn'), error: record('error') };

beforeAll(async () => {
  vapidKeys = await generateVapidKeys();
});

beforeEach(async () => {
  await db.delete(pushSubscription);
  pushService.reset();
  now = startedAt;
  logged = [];
});

afterAll(async () => {
  await pushService.stop();
  await database.drop();
});

const message: PushMessage = {
  title: 'Liverpool – Arsenal',
  body: 'Výkop o 60 minút',
  navigate: 'https://app.example.test/calendar',
  lang: 'sk',
  expiresAt: new Date(startedAt.getTime() + hourMs),
};

const createSender = (transport: PushTransport = pushService.transport) =>
  createPushSender({
    subscriptions,
    vapid: { ...vapidKeys, subject },
    clock: () => now,
    transport,
  });

const subscribe = async (endpoint: string, failures = 0) => {
  const receiver = createPushReceiver();
  const { id } = await subscriptions.upsert({
    endpoint,
    p256dh: receiver.p256dh,
    auth: receiver.auth,
    label: 'iPhone',
    userAgent: null,
  });
  await db
    .update(pushSubscription)
    .set({ consecutiveFailures: failures })
    .where(eq(pushSubscription.id, id));
  return { id, receiver };
};

const decodeVapidHeader = (header: string | undefined) => {
  const [, claims = '', publicKey] =
    /^vapid t=[\w-]+\.([\w-]+)\.[\w-]+, k=([\w-]+)$/.exec(header ?? '') ?? [];
  const decoded: unknown = JSON.parse(Buffer.from(claims, 'base64url').toString('utf8'));
  return { claims: decoded, publicKey };
};

describe('createPushSender', () => {
  it('delivers an encrypted declarative payload the browser can read', async () => {
    const { id, receiver } = await subscribe(appleEndpoint, 4);

    const deliveries = await createSender()({ message, log });

    expect(deliveries).toEqual([{ subscriptionId: id, status: 'delivered' }]);
    const [push] = pushService.received;
    expect(push).toMatchObject({
      method: 'POST',
      path: '/QGuQyavXutnMH8jYfMpM',
      headers: { ttl: '3600', urgency: 'high', 'content-encoding': 'aes128gcm' },
    });
    expect(JSON.parse(receiver.decrypt(push?.body ?? Buffer.alloc(0)))).toMatchObject({
      web_push: 8030,
      notification: { title: message.title, body: message.body, navigate: message.navigate },
    });
    expect(decodeVapidHeader(push?.headers.authorization)).toMatchObject({
      claims: { aud: 'https://web.push.apple.com', sub: subject },
      publicKey: vapidKeys.publicKey,
    });
    expect(await subscriptions.list()).toMatchObject([
      { id, lastSuccessAt: startedAt, consecutiveFailures: 0 },
    ]);
  });

  it.each([404, 410])('deletes the subscription on HTTP %i', async (status) => {
    const { id } = await subscribe(appleEndpoint);
    pushService.replyTo(appleEndpoint, { status });

    const deliveries = await createSender()({ message, log });

    expect(deliveries).toEqual([
      {
        subscriptionId: id,
        status: 'failed',
        error: `Subscription expired (HTTP ${String(status)})`,
        removed: true,
      },
    ]);
    expect(await subscriptions.list()).toEqual([]);
  });

  it.each([400, 403, 413, 429, 500, 503])('counts HTTP %i as a failure', async (status) => {
    const { id } = await subscribe(appleEndpoint, 1);
    pushService.replyTo(appleEndpoint, { status });

    const deliveries = await createSender()({ message, log });

    expect(deliveries).toEqual([
      {
        subscriptionId: id,
        status: 'failed',
        error: `Push service answered HTTP ${String(status)}`,
        removed: false,
      },
    ]);
    expect(await subscriptions.list()).toMatchObject([
      { id, consecutiveFailures: 2, lastSuccessAt: null },
    ]);
  });

  it('does not follow a redirect', async () => {
    await subscribe(appleEndpoint);
    pushService.replyTo(appleEndpoint, { status: 307, headers: { location: '/elsewhere' } });

    const deliveries = await createSender()({ message, log });

    expect(deliveries).toMatchObject([{ status: 'failed', removed: false }]);
    expect(pushService.received).toHaveLength(1);
  });

  it('deletes the subscription on the 10th failure in a row, not on the 9th', async () => {
    await subscribe(appleEndpoint, 8);
    pushService.replyTo(appleEndpoint, { status: 500 });
    const send = createSender();

    expect(await send({ message, log })).toMatchObject([{ status: 'failed', removed: false }]);
    expect(await subscriptions.list()).toHaveLength(1);

    expect(await send({ message, log })).toMatchObject([{ status: 'failed', removed: true }]);
    expect(await subscriptions.list()).toEqual([]);
  });

  it('counts a connection failure and still delivers to the other devices', async () => {
    const broken = await subscribe(appleEndpoint);
    const working = await subscribe(fcmEndpoint);

    const deliveries = await createSender((endpoint, init) =>
      endpoint === appleEndpoint
        ? Promise.reject(new TypeError('fetch failed'))
        : pushService.transport(endpoint, init),
    )({ message, log });

    expect(deliveries).toEqual([
      {
        subscriptionId: broken.id,
        status: 'failed',
        error: 'Push could not be sent',
        removed: false,
      },
      { subscriptionId: working.id, status: 'delivered' },
    ]);
  });

  it('counts keys it cannot encrypt for as a failure', async () => {
    const { id } = await subscribe(appleEndpoint);
    // Well-formed (65 bytes, 0x04 prefix), but not a point on the P-256 curve.
    await db.update(pushSubscription).set({ p256dh: `BA${'a'.repeat(85)}` });

    expect(await createSender()({ message, log })).toMatchObject([
      { subscriptionId: id, status: 'failed', removed: false },
    ]);
    expect(pushService.received).toEqual([]);
  });

  it('sends nothing to a host that is not an allowed push service', async () => {
    await subscribe('https://push.example.com/abc');

    expect(await createSender()({ message, log })).toMatchObject([
      { status: 'failed', error: 'Push service host is not allowed', removed: false },
    ]);
    expect(pushService.received).toEqual([]);
  });

  it('never logs the endpoint, not even when the push service repeats it', async () => {
    const endpoint = 'https://wns2-par02p.notify.windows.com/w/secret-path?token=secret-token';
    await subscribe(endpoint);
    pushService.replyTo(endpoint, {
      status: 400,
      body: 'Bad request: /w/secret-path, ?token=secret-token',
    });

    await createSender()({ message, log });

    expect(logged).toMatchObject([
      {
        level: 'warn',
        text: 'push failed',
        fields: {
          endpointHost: 'wns2-par02p.notify.windows.com',
          status: 400,
          responseSample: 'Bad request: [endpoint], [endpoint]',
        },
      },
    ]);
    expect(JSON.stringify(logged)).not.toMatch(/secret-(?:path|token)/);
  });

  it('reuses the VAPID token of a push service for six hours', async () => {
    await subscribe(appleEndpoint);
    const send = createSender();
    const tokenAt = async (hours: number) => {
      now = new Date(startedAt.getTime() + hours * hourMs);
      await send({ message: { ...message, expiresAt: null }, log });
      return pushService.received.at(-1)?.headers.authorization;
    };

    const first = await tokenAt(0);
    expect(await tokenAt(5.9)).toBe(first);
    expect(await tokenAt(6)).not.toBe(first);
  });

  it('returns nothing when no device is subscribed', async () => {
    expect(await createSender()({ message, log })).toEqual([]);
  });
});
