import { errorResponseSchema } from '@projectu/core-schemas';
import type { HTTPMethods, RouteOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../test/app.ts';
import { createTestSessions } from '../../test/sessions.ts';
import type { AuthEventsRoutesOptions } from '../modules/auth/auth-events.routes.ts';
import type { PasskeyOptions } from '../modules/auth/credentials.routes.ts';
import type { LoginOptions } from '../modules/auth/login.routes.ts';
import type { RecoveryOptions } from '../modules/auth/recovery.routes.ts';
import {
  fullSessionLifetimeMs,
  sessionRenewalIntervalMs,
} from '../modules/auth/session.service.ts';
import type { DeadlinesRoutesOptions } from '../modules/deadlines/routes.ts';
import type { SubjectsRoutesOptions } from '../modules/deadlines/subjects.routes.ts';
import type { InboxRoutesOptions } from '../modules/inbox/routes.ts';
import type { NotificationListRoutesOptions } from '../modules/notifications/list.routes.ts';
import type { NotificationSettingsRoutesOptions } from '../modules/notifications/settings.routes.ts';
import type { PushRoutesOptions } from '../modules/push/routes.ts';
import type { SpoilerRoutesOptions } from '../modules/sports/spoiler.routes.ts';
import type { SystemSummaryRoutesOptions } from '../modules/system/summary.routes.ts';
import type { TelegramStatusRoutesOptions } from '../modules/telegram/status.routes.ts';
import type { TelegramTestMessageRoutesOptions } from '../modules/telegram/test-message.routes.ts';
import type { TelegramWebhookRoutesOptions } from '../modules/telegram/webhook.routes.ts';
import { isPublicRoute, publicRoutes, sessionOf } from './auth.ts';

type RouteHook = (route: RouteOptions) => void;

const notReached = () => Promise.reject(new Error('the auth hook rejects before the handler'));

/** Login dependencies that are never called: these tests stop at the auth hook. */
const unreachableLogin: LoginOptions = {
  webauthn: {
    registrationOptions: notReached,
    verifyRegistration: notReached,
    authenticationOptions: notReached,
    verifyAuthentication: notReached,
  },
  authEvents: notReached,
  clock: () => new Date(),
};

/** Passkey management dependencies that are never called, for the same reason. */
const unreachablePasskeys: PasskeyOptions = {
  ...unreachableLogin,
  securityAlerts: notReached,
  credentials: {
    findByCredentialId: notReached,
    recordUse: notReached,
    list: notReached,
    userHandle: notReached,
    add: notReached,
    rename: notReached,
    remove: notReached,
  },
};

/** Recovery dependencies that are never called, for the same reason. */
const unreachableRecovery: RecoveryOptions = {
  ...unreachablePasskeys,
  recoveryCodes: { consume: notReached, replaceAll: notReached, countUnused: notReached },
};

/** Security log dependencies that are never called, for the same reason. */
const unreachableSecurityLog: AuthEventsRoutesOptions = { authEvents: notReached };

/** System summary dependencies that are never called, for the same reason. */
const unreachableSystemSummary: SystemSummaryRoutesOptions = { summary: notReached };

/** Deadline dependencies that are never called, for the same reason. */
const unreachableDeadlines: DeadlinesRoutesOptions = {
  deadlines: {
    list: notReached,
    get: notReached,
    create: notReached,
    update: notReached,
    remove: notReached,
  },
  clock: () => new Date(),
};

/** Subject dependencies that are never called, for the same reason. */
const unreachableSubjects: SubjectsRoutesOptions = {
  subjects: { list: notReached, create: notReached, update: notReached },
};

/** Inbox dependencies that are never called, for the same reason. */
const unreachableInbox: InboxRoutesOptions = {
  inbox: {
    list: notReached,
    create: notReached,
    archive: notReached,
    convertToDeadline: notReached,
    remove: notReached,
  },
  clock: () => new Date(),
};

/** Notification settings dependencies that are never called, for the same reason. */
const unreachableNotificationSettings: NotificationSettingsRoutesOptions = {
  settings: { read: notReached, update: notReached },
  clock: () => new Date(),
};

/** Notification list dependencies that are never called, for the same reason. */
const unreachableNotificationList: NotificationListRoutesOptions = { notifications: notReached };
/** Spoiler dependencies that are never called, for the same reason. */
const unreachableSpoilers: SpoilerRoutesOptions = {
  spoilers: {
    readSettings: notReached,
    updateSettings: notReached,
    markWatched: notReached,
    unmarkWatched: notReached,
  },
};

/** Push subscription dependencies that are never called, for the same reason. */
const unreachablePush: PushRoutesOptions = {
  subscriptions: {
    upsert: notReached,
    list: notReached,
    rename: notReached,
    remove: notReached,
    recordSuccess: notReached,
    recordFailure: notReached,
  },
  vapidPublicKey: `BA${'a'.repeat(85)}`,
  sendPush: notReached,
  readLocale: notReached,
  appOrigin: testAppOrigin,
};

/** Telegram webhook dependencies that are never called: the secret check rejects first. */
const unreachableTelegramWebhook: TelegramWebhookRoutesOptions = {
  secret: 's'.repeat(43),
  allowedChatId: 1,
  updates: { processOnce: notReached },
  handleUpdate: notReached,
};

/** Telegram test message dependencies that are never called: the auth hook rejects first. */
const unreachableTelegramTestMessage: TelegramTestMessageRoutesOptions = {
  client: { sendMessage: notReached },
  chatId: 1,
  readLocale: notReached,
};

/** Telegram status dependencies that are never called: the auth hook rejects first. */
const unreachableTelegramStatus: TelegramStatusRoutesOptions = {
  client: { getWebhookInfo: notReached },
  appOrigin: testAppOrigin,
};

/**
 * The production app (with login, logout, step-up, sessions, passkeys, recovery, the security
 * log, the system summary, deadlines, subjects, the inbox, notification settings, the notification list,
 * spoilers, Web Push, the Telegram webhook, the Telegram test message and the Telegram status) plus
 * two protected probe routes. `onRoute` is attached before any route exists, so it sees every route
 * — the plugins of `buildApp` load only at `ready()`.
 */
const createApp = (testSessions = createTestSessions(), onRoute?: RouteHook) => {
  const app = buildTestApp({
    sessions: testSessions.sessions,
    login: unreachableLogin,
    passkeys: unreachablePasskeys,
    recovery: unreachableRecovery,
    securityLog: unreachableSecurityLog,
    systemSummary: unreachableSystemSummary,
    deadlines: unreachableDeadlines,
    subjects: unreachableSubjects,
    inbox: unreachableInbox,
    notificationSettings: unreachableNotificationSettings,
    notificationList: unreachableNotificationList,
    spoilers: unreachableSpoilers,
    push: unreachablePush,
    telegramWebhook: unreachableTelegramWebhook,
    telegramTestMessage: unreachableTelegramTestMessage,
    telegramStatus: unreachableTelegramStatus,
  });
  if (onRoute !== undefined) {
    app.addHook('onRoute', onRoute);
  }
  app.get('/api/probe', (request) => ({ sessionId: sessionOf(request).id }));
  app.post('/api/probe', () => ({ ok: true }));
  return app;
};

const errorCodeOf = (body: string) => errorResponseSchema.parse(JSON.parse(body)).error.code;

/** Route URL with every parameter filled in, e.g. `/api/items/:id` → `/api/items/x`. */
const concreteUrl = (url: string) => url.replace(/:[^/]+/g, 'x').replace(/\*/g, 'x');

const methodsOf = (route: RouteOptions): readonly HTTPMethods[] =>
  typeof route.method === 'string' ? [route.method] : route.method;

describe('route enumeration', () => {
  it('answers every registered non-public route with 401 without a session', async () => {
    const routes: { method: HTTPMethods; url: string }[] = [];
    const app = createApp(createTestSessions(), (route) => {
      for (const method of methodsOf(route)) {
        routes.push({ method, url: route.url });
      }
    });
    await app.ready();

    const protectedRoutes = routes.filter((route) => !isPublicRoute(route));
    // The probe routes of this test guarantee the check never runs on an empty list.
    expect(protectedRoutes.map((route) => `${route.method} ${route.url}`)).toEqual(
      expect.arrayContaining([
        'GET /api/probe',
        'HEAD /api/probe',
        'POST /api/probe',
        'POST /api/auth/logout',
        'POST /api/auth/logout/everywhere',
        'POST /api/auth/step-up/options',
        'POST /api/auth/step-up/verify',
        'GET /api/auth/passkeys',
        'POST /api/auth/passkeys/options',
        'POST /api/auth/passkeys/verify',
        'PATCH /api/auth/passkeys/:id',
        'DELETE /api/auth/passkeys/:id',
        'GET /api/auth/sessions',
        'DELETE /api/auth/sessions/:id',
        'POST /api/auth/recovery/passkey/options',
        'POST /api/auth/recovery/passkey/verify',
        'GET /api/auth/recovery-codes',
        'POST /api/auth/recovery-codes',
        'GET /api/auth/events',
        'GET /api/system/summary',
        'GET /api/deadlines',
        'POST /api/deadlines',
        'GET /api/deadlines/:id',
        'PATCH /api/deadlines/:id',
        'DELETE /api/deadlines/:id',
        'GET /api/subjects',
        'POST /api/subjects',
        'PATCH /api/subjects/:id',
        'GET /api/inbox',
        'POST /api/inbox',
        'POST /api/inbox/:id/archive',
        'POST /api/inbox/:id/convert-to-deadline',
        'DELETE /api/inbox/:id',
        'GET /api/notifications/settings',
        'PATCH /api/notifications/settings',
        'GET /api/notifications',
        'GET /api/sports/spoiler-settings',
        'PATCH /api/sports/spoiler-settings',
        'PUT /api/sports/events/:id/watch',
        'DELETE /api/sports/events/:id/watch',
        'POST /api/push/subscriptions',
        'GET /api/push/subscriptions',
        'PATCH /api/push/subscriptions/:id',
        'DELETE /api/push/subscriptions/:id',
        'POST /api/push/test',
        'POST /api/telegram/test',
        'GET /api/telegram/status',
        'GET /api/tools/whoami',
      ]),
    );
    for (const route of protectedRoutes) {
      const response = await app.inject({
        method: route.method,
        url: concreteUrl(route.url),
        headers: { origin: testAppOrigin },
      });
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(401);
      // A HEAD response has no body to inspect.
      if (route.method !== 'HEAD') {
        expect(errorCodeOf(response.body)).toBe('unauthorized');
      }
    }
  });

  it.each(['/api/health/live', '/api/push/vapid-public-key'])(
    'keeps the registered public route %s reachable without a session',
    async (url) => {
      const app = createApp();
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(200);
    },
  );
});

describe('isPublicRoute', () => {
  it.each([
    ['GET', '/api/health/live', true],
    ['HEAD', '/api/health/ready', true],
    ['POST', '/api/auth/login/verify', true],
    ['GET', '/api/auth/login/verify', false],
    ['POST', '/api/health/live', false],
    ['GET', '/api/health', false],
    ['GET', undefined, false],
  ] as const)('%s %s → %s', (method, url, expected) => {
    expect(isPublicRoute({ method, url })).toBe(expected);
  });

  it('lists only API paths with GET or POST', () => {
    for (const route of publicRoutes) {
      expect(route.url).toMatch(/^\/api\//);
    }
  });
});

describe('auth hook', () => {
  it('lets a request with a full session through and exposes the session', async () => {
    const testSessions = createTestSessions();
    const cookie = await testSessions.signIn();
    const response = await createApp(testSessions).inject({
      method: 'GET',
      url: '/api/probe',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    const [session] = testSessions.repository.rows.values();
    expect(response.json()).toEqual({ sessionId: session?.id });
  });

  it('finds the session cookie among other cookies', async () => {
    const testSessions = createTestSessions();
    const cookie = await testSessions.signIn();
    const response = await createApp(testSessions).inject({
      method: 'GET',
      url: '/api/probe',
      headers: { cookie: `theme=dark; ${cookie}; other=1` },
    });
    expect(response.statusCode).toBe(200);
  });

  it.each([
    ['no cookie header', undefined],
    ['other cookies only', 'theme=dark'],
    ['an unknown token', `__Host-session=${'A'.repeat(43)}`],
    ['a malformed token', '__Host-session=abc'],
    ['the token under a cookie name without the prefix', 'session=x'],
  ])('rejects %s with 401', async (_case, cookie) => {
    const response = await createApp().inject({
      method: 'GET',
      url: '/api/probe',
      headers: cookie === undefined ? {} : { cookie },
    });
    expect(response.statusCode).toBe(401);
    expect(errorCodeOf(response.body)).toBe('unauthorized');
  });

  it('rejects an expired session', async () => {
    let now = new Date('2026-03-01T12:00:00Z');
    const testSessions = createTestSessions({ clock: () => now });
    const cookie = await testSessions.signIn();
    now = new Date(now.getTime() + fullSessionLifetimeMs);
    const response = await createApp(testSessions).inject({
      method: 'GET',
      url: '/api/probe',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(401);
  });

  it('refuses a recovery session on other routes with 403', async () => {
    const testSessions = createTestSessions();
    const cookie = await testSessions.signIn('recovery');
    const response = await createApp(testSessions).inject({
      method: 'GET',
      url: '/api/probe',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response.body)).toBe('recovery-session');
  });

  it.each(['options', 'verify'])(
    'refuses a full session on the recovery passkey %s route with 403',
    async (step) => {
      const testSessions = createTestSessions();
      const cookie = await testSessions.signIn();
      const response = await createApp(testSessions).inject({
        method: 'POST',
        url: `/api/auth/recovery/passkey/${step}`,
        headers: { cookie, origin: testAppOrigin },
      });
      expect(response.statusCode).toBe(403);
      expect(errorCodeOf(response.body)).toBe('recovery-session-required');
    },
  );

  it('answers unknown URLs with 401 without a session and 404 with one', async () => {
    const testSessions = createTestSessions();
    const app = createApp(testSessions);
    const anonymous = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(anonymous.statusCode).toBe(401);

    const cookie = await testSessions.signIn();
    const signedIn = await app.inject({ method: 'GET', url: '/api/nope', headers: { cookie } });
    expect(signedIn.statusCode).toBe(404);
  });

  it('rejects an anonymous request before its body is parsed', async () => {
    const response = await createApp().inject({
      method: 'POST',
      url: '/api/probe',
      headers: { 'content-type': 'application/json', origin: testAppOrigin },
      payload: '{"broken":',
    });
    expect(response.statusCode).toBe(401);
  });

  it('refreshes the cookie with the exact flags of ADR 0005 only when the session was extended', async () => {
    let now = new Date('2026-03-01T12:00:00Z');
    const testSessions = createTestSessions({ clock: () => now });
    const cookie = await testSessions.signIn();
    const app = createApp(testSessions);

    const fresh = await app.inject({ method: 'GET', url: '/api/probe', headers: { cookie } });
    expect(fresh.headers['set-cookie']).toBeUndefined();

    now = new Date(now.getTime() + sessionRenewalIntervalMs);
    const renewed = await app.inject({ method: 'GET', url: '/api/probe', headers: { cookie } });
    expect(renewed.headers['set-cookie']).toBe(
      `${cookie}; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
  });
});
