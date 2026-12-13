import { randomUUID } from 'node:crypto';
import {
  errorResponseSchema,
  pushSubscriptionInfoSchema,
  pushSubscriptionListResponseSchema,
  pushTestResponseSchema,
  vapidPublicKeyResponseSchema,
  type PushSubscribeRequest,
} from '@projectu/core-schemas';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createPushReceiver, startFakePushService } from '../../../test/push-service.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import { appSettings, pushSubscription } from '../../db/schema/index.ts';
import { createLocaleReader } from '../settings/locale.ts';
import { createPushSubscriptionRepository } from './repository.ts';
import { createPushSender } from './sender.ts';
import { generateVapidKeys } from './vapid.ts';

const database = await createTestDatabase();
const { db } = database;

const pushService = await startFakePushService();
const vapidKeys = await generateVapidKeys();
const vapidPublicKey = vapidKeys.publicKey;
const subscriptions = createPushSubscriptionRepository(db);
const appleEndpoint = 'https://web.push.apple.com/QGuQyavXutnMH8jYfMpM';
const fcmEndpoint = 'https://fcm.googleapis.com/fcm/send/dpH5lCsTSSM:APA91bHq';
const p256dh = `BA${'a'.repeat(85)}`;
const authSecret = 'a'.repeat(22);

let testSessions = createTestSessions();
let app = buildTestApp();
let cookie = '';

beforeEach(async () => {
  await db.delete(pushSubscription);
  await db.update(appSettings).set({ locale: 'sk' });
  pushService.reset();
  testSessions = createTestSessions();
  app = buildTestApp({
    sessions: testSessions.sessions,
    push: {
      subscriptions,
      vapidPublicKey,
      sendPush: createPushSender({
        subscriptions,
        vapid: { ...vapidKeys, subject: 'mailto:owner@example.test' },
        clock: () => new Date(),
        transport: pushService.transport,
      }),
      readLocale: createLocaleReader(db),
      appOrigin: testAppOrigin,
    },
  });
  cookie = await testSessions.signIn();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await pushService.stop();
  await database.drop();
});

const subscribeBody = (overrides: Partial<PushSubscribeRequest> = {}): PushSubscribeRequest => ({
  endpoint: appleEndpoint,
  keys: { p256dh, auth: authSecret },
  label: 'iPhone',
  ...overrides,
});

const subscribe = (body: object, userAgent = 'Mozilla/5.0 (iPhone)') =>
  app.inject({
    method: 'POST',
    url: '/api/push/subscriptions',
    headers: { cookie, origin: testAppOrigin, 'user-agent': userAgent },
    payload: body,
  });

const subscribed = async (body: PushSubscribeRequest) => {
  const response = await subscribe(body);
  expect(response.statusCode).toBe(201);
  return pushSubscriptionInfoSchema.parse(response.json());
};

const listSubscriptions = async () => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/push/subscriptions',
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return pushSubscriptionListResponseSchema.parse(response.json()).subscriptions;
};

const rename = (id: string, label: string) =>
  app.inject({
    method: 'PATCH',
    url: `/api/push/subscriptions/${id}`,
    headers: { cookie, origin: testAppOrigin },
    payload: { label },
  });

const remove = (id: string) =>
  app.inject({
    method: 'DELETE',
    url: `/api/push/subscriptions/${id}`,
    headers: { cookie, origin: testAppOrigin },
  });

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

describe('GET /api/push/vapid-public-key', () => {
  it('returns the configured public key without a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/push/vapid-public-key' });

    expect(response.statusCode).toBe(200);
    expect(vapidPublicKeyResponseSchema.parse(response.json())).toEqual({
      publicKey: vapidPublicKey,
    });
  });
});

describe('POST /api/push/subscriptions', () => {
  it('stores a subscription and returns it without the endpoint or keys', async () => {
    const response = await subscribe(subscribeBody());

    expect(response.statusCode).toBe(201);
    const [row] = await db.select().from(pushSubscription);
    expect(row).toMatchObject({ endpoint: appleEndpoint, p256dh, auth: authSecret });
    // Compared as raw JSON: nothing beyond these members may leave the server.
    expect(response.json()).toStrictEqual({
      id: row?.id,
      label: 'iPhone',
      endpointHost: 'web.push.apple.com',
      userAgent: 'Mozilla/5.0 (iPhone)',
      createdAt: row?.createdAt.toISOString(),
      lastSuccessAt: null,
      consecutiveFailures: 0,
    });
  });

  it('stores padded keys unpadded', async () => {
    await subscribed(subscribeBody({ keys: { p256dh: `${p256dh}=`, auth: `${authSecret}==` } }));

    const [row] = await db.select().from(pushSubscription);
    expect(row).toMatchObject({ p256dh, auth: authSecret });
  });

  it('updates a known endpoint in place and resets its failures', async () => {
    const first = await subscribed(subscribeBody());
    await db
      .update(pushSubscription)
      .set({ consecutiveFailures: 3 })
      .where(eq(pushSubscription.id, first.id));
    const newKey = `BB${'b'.repeat(85)}`;

    const second = await subscribed(
      subscribeBody({ label: 'My iPhone', keys: { p256dh: newKey, auth: authSecret } }),
    );

    expect(second).toMatchObject({
      id: first.id,
      createdAt: first.createdAt,
      label: 'My iPhone',
      consecutiveFailures: 0,
    });
    const rows = await db.select().from(pushSubscription);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.p256dh).toBe(newKey);
  });

  it.each([
    ['a host that is not a push service', subscribeBody({ endpoint: 'https://example.com/push' })],
    ['an http endpoint', subscribeBody({ endpoint: 'http://web.push.apple.com/abc' })],
    ['a short p256dh key', subscribeBody({ keys: { p256dh: 'BAaa', auth: authSecret } })],
    ['an empty label', subscribeBody({ label: '  ' })],
    ['a missing keys object', { endpoint: appleEndpoint, label: 'iPhone' }],
  ])('rejects %s with 400 and stores nothing', async (_case, body) => {
    const response = await subscribe(body);

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await db.select().from(pushSubscription)).toEqual([]);
  });
});

describe('GET /api/push/subscriptions', () => {
  it('lists subscriptions oldest first with their push service host', async () => {
    const apple = await subscribed(subscribeBody());
    const chrome = await subscribed(subscribeBody({ endpoint: fcmEndpoint, label: 'Desktop' }));

    const list = await listSubscriptions();

    expect(list).toEqual([apple, chrome]);
    expect(list.map((subscription) => subscription.endpointHost)).toEqual([
      'web.push.apple.com',
      'fcm.googleapis.com',
    ]);
  });

  it('returns an empty list when nothing is subscribed', async () => {
    expect(await listSubscriptions()).toEqual([]);
  });
});

describe('PATCH /api/push/subscriptions/:id', () => {
  it('renames a subscription', async () => {
    const created = await subscribed(subscribeBody());

    const response = await rename(created.id, '  Work iPhone ');

    expect(response.statusCode).toBe(200);
    expect(pushSubscriptionInfoSchema.parse(response.json())).toEqual({
      ...created,
      label: 'Work iPhone',
    });
    expect(await listSubscriptions()).toEqual([{ ...created, label: 'Work iPhone' }]);
  });

  it('answers 404 for an unknown id and 400 for a malformed id or label', async () => {
    const created = await subscribed(subscribeBody());

    const unknown = await rename(randomUUID(), 'Laptop');
    expect(unknown.statusCode).toBe(404);
    expect(errorCodeOf(unknown)).toBe('push-subscription-not-found');

    const malformedId = await rename('not-a-uuid', 'Laptop');
    expect(malformedId.statusCode).toBe(400);
    expect(errorCodeOf(malformedId)).toBe('validation');

    const tooLong = await rename(created.id, 'x'.repeat(65));
    expect(tooLong.statusCode).toBe(400);
    expect(errorCodeOf(tooLong)).toBe('validation');
  });
});

describe('DELETE /api/push/subscriptions/:id', () => {
  it('deletes a subscription', async () => {
    const created = await subscribed(subscribeBody());
    const kept = await subscribed(subscribeBody({ endpoint: fcmEndpoint, label: 'Desktop' }));

    const response = await remove(created.id);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(await listSubscriptions()).toEqual([kept]);
  });

  it('answers 404 for an unknown id and 400 for a malformed id', async () => {
    const unknown = await remove(randomUUID());
    expect(unknown.statusCode).toBe(404);
    expect(errorCodeOf(unknown)).toBe('push-subscription-not-found');

    const malformed = await remove('not-a-uuid');
    expect(malformed.statusCode).toBe(400);
    expect(errorCodeOf(malformed)).toBe('validation');
  });
});

describe('POST /api/push/test', () => {
  const sendTest = (headers: Record<string, string> = { cookie, origin: testAppOrigin }) =>
    app.inject({ method: 'POST', url: '/api/push/test', headers });

  it.each([
    ['sk', 'Testovacie upozornenie'],
    ['en', 'Test notification'],
  ] as const)('sends a notification in the saved language (%s)', async (locale, title) => {
    await db.update(appSettings).set({ locale });
    const receiver = createPushReceiver();
    await subscribed(subscribeBody({ keys: { p256dh: receiver.p256dh, auth: receiver.auth } }));

    const response = await sendTest();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ delivered: 1, failed: 0, removed: 0 });
    const [push] = pushService.received;
    expect(JSON.parse(receiver.decrypt(push?.body ?? Buffer.alloc(0)))).toMatchObject({
      notification: { title, lang: locale, navigate: `${testAppOrigin}/` },
    });
  });

  it('counts the outcome over all subscriptions', async () => {
    const replies = { accepted: 201, failing: 500, gone: 410 };
    for (const [name, status] of Object.entries(replies)) {
      const endpoint = `${appleEndpoint}-${name}`;
      const { p256dh: key, auth } = createPushReceiver();
      await subscribed(subscribeBody({ endpoint, label: name, keys: { p256dh: key, auth } }));
      pushService.replyTo(endpoint, { status });
    }

    const response = await sendTest();

    expect(pushTestResponseSchema.parse(response.json())).toEqual({
      delivered: 1,
      failed: 1,
      removed: 1,
    });
    expect((await listSubscriptions()).map(({ label }) => label)).toEqual(['accepted', 'failing']);
  });

  it('answers with zeros when no device is subscribed', async () => {
    const response = await sendTest();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ delivered: 0, failed: 0, removed: 0 });
  });

  it('refuses a request of another origin', async () => {
    const response = await sendTest({ cookie, origin: 'https://evil.example.test' });

    expect(response.statusCode).toBe(403);
    expect(pushService.received).toEqual([]);
  });
});

describe('without Web Push configured', () => {
  it('registers none of the push routes', async () => {
    const disabledSessions = createTestSessions();
    const disabled = buildTestApp({ sessions: disabledSessions.sessions });
    const signedIn = await disabledSessions.signIn();

    try {
      for (const url of ['/api/push/vapid-public-key', '/api/push/subscriptions']) {
        const response = await disabled.inject({
          method: 'GET',
          url,
          headers: { cookie: signedIn },
        });
        expect(response.statusCode, url).toBe(404);
      }
    } finally {
      await disabled.close();
    }
  });
});
