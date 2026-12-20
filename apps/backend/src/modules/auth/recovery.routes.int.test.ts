import {
  errorResponseSchema,
  recoveryCodeStatusResponseSchema,
  recoveryCodesResponseSchema,
  registrationOptionsSchema,
} from '@projectu/core-schemas';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import {
  createTestAuthenticator,
  type TestAuthenticator,
} from '../../../test/webauthn-authenticator.ts';
import {
  appSettings,
  authEvent,
  notification,
  recoveryCode,
  session,
  webauthnChallenge,
  webauthnCredential,
} from '../../db/schema/index.ts';
import { sessionCookieName } from '../../plugins/auth.ts';
import { createSecurityAlertSender } from '../notifications/system.ts';
import { createAuthEventWriter, type AuthEventKind } from './auth-event.ts';
import { createChallengeRepository } from './challenge.repository.ts';
import { createCredentialRepository } from './credential.repository.ts';
import {
  createRecoveryCodeRepository,
  hashRecoveryCode,
  issueRecoveryCodes,
  normalizeRecoveryCode,
} from './recovery-codes.ts';
import type { SecurityAlertSender } from './security-alert.ts';
import { createSessionRepository } from './session.repository.ts';
import {
  createSessionService,
  fullSessionLifetimeMs,
  hashSessionToken,
  recoverySessionLifetimeMs,
} from './session.service.ts';
import { createWebAuthnService, generateUserHandle } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

const start = new Date('2026-03-01T12:00:00Z');
let now = start;
const clock = () => now;

const recoveryCodes = createRecoveryCodeRepository(db);
const credentials = createCredentialRepository(db);
const webauthn = createWebAuthnService({
  appOrigin: testAppOrigin,
  rpId: new URL(testAppOrigin).hostname,
  rpName: 'Dashboard',
  challenges: createChallengeRepository(db),
  credentials,
});
const sessions = createSessionService({ repository: createSessionRepository(db), clock });
const authEvents = createAuthEventWriter(db);

/** With login routes too, so the recovery session can be tried on real protected routes. */
const createApp = (securityAlerts: SecurityAlertSender = createSecurityAlertSender(db)) =>
  buildTestApp({
    sessions,
    login: { webauthn, authEvents, clock },
    recovery: { recoveryCodes, webauthn, credentials, authEvents, securityAlerts, clock },
  });

let app = createApp();
let codes: readonly string[] = [];
let userHandle = generateUserHandle();

beforeEach(async () => {
  await db.delete(session);
  await db.delete(authEvent);
  await db.delete(notification);
  await db.delete(webauthnCredential);
  await db.delete(webauthnChallenge);
  userHandle = generateUserHandle();
  await db.update(appSettings).set({ webauthnUserHandle: userHandle });
  now = start;
  codes = await issueRecoveryCodes(recoveryCodes);
  app = createApp();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

const firstCode = (): string => {
  const [code] = codes;
  if (code === undefined) {
    throw new Error('no recovery codes issued');
  }
  return code;
};

const recover = ({ code, cookie }: { readonly code: string; readonly cookie?: string }) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/recovery',
    headers: {
      origin: testAppOrigin,
      'user-agent': 'vitest-browser',
      ...(cookie === undefined ? {} : { cookie }),
    },
    payload: { code },
  });

const sessionCookieOf = (response: LightMyRequestResponse) =>
  response.cookies.find((entry) => entry.name === sessionCookieName);

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

const auditTrail = async () =>
  (await db.select().from(authEvent)).map(({ kind, detail }) => ({ kind, detail }));

/** The security events the owner is notified about. */
const alertedEvents = async () =>
  (await db.select({ params: notification.params }).from(notification)).map(({ params }) => params);
const alertOf = (authEvent: AuthEventKind) => ({ reason: 'security_event', authEvent });

const usedAtOf = async (code: string) => {
  const normalized = normalizeRecoveryCode(code);
  if (normalized === undefined) {
    throw new Error(`not a recovery code: ${code}`);
  }
  const [row] = await db
    .select({ usedAt: recoveryCode.usedAt })
    .from(recoveryCode)
    .where(eq(recoveryCode.codeHash, hashRecoveryCode(normalized)));
  return row?.usedAt;
};

/** Signs in with a code and returns the recovery session's cookie header. */
const recoveryCookie = async (): Promise<string> => {
  const response = await recover({ code: firstCode() });
  expect(response.statusCode).toBe(204);
  const cookie = sessionCookieOf(response);
  if (cookie === undefined) {
    throw new Error('recovery set no session cookie');
  }
  return `${sessionCookieName}=${cookie.value}`;
};

describe('POST /api/auth/recovery', () => {
  it('opens a 15-minute recovery session with a code typed in lower case with spaces', async () => {
    const typed = firstCode().toLowerCase().replaceAll('-', ' ');

    const response = await recover({ code: ` ${typed} ` });

    expect(response.statusCode).toBe(204);
    const cookie = sessionCookieOf(response);
    expect(cookie).toMatchObject({
      maxAge: recoverySessionLifetimeMs / 1000,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
    });
    const rows = await db.select().from(session);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      scope: 'recovery',
      tokenHash: hashSessionToken(cookie?.value ?? ''),
      expiresAt: new Date(now.getTime() + recoverySessionLifetimeMs),
      userAgent: 'vitest-browser',
    });
    expect(await usedAtOf(firstCode())).toEqual(now);
    expect(await auditTrail()).toEqual([{ kind: 'recovery_code_used', detail: null }]);
    expect(await alertedEvents()).toEqual([alertOf('recovery_code_used')]);
  });

  it('accepts each code only once', async () => {
    expect((await recover({ code: firstCode() })).statusCode).toBe(204);

    const reuse = await recover({ code: firstCode() });

    expect(reuse.statusCode).toBe(400);
    expect(errorCodeOf(reuse)).toBe('invalid-recovery-code');
    expect(sessionCookieOf(reuse)).toBeUndefined();
    expect(await db.select().from(session)).toHaveLength(1);
    expect(await alertedEvents()).toHaveLength(1);
  });

  it('lets only one of two concurrent uses of the same code through', async () => {
    const responses = await Promise.all([
      recover({ code: firstCode() }),
      recover({ code: firstCode() }),
    ]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([204, 400]);
    expect(await db.select().from(session)).toHaveLength(1);
  });

  it('leaves the other codes usable', async () => {
    expect((await recover({ code: firstCode() })).statusCode).toBe(204);

    expect((await recover({ code: codes[1] ?? '' })).statusCode).toBe(204);
  });

  it.each([
    ['an unknown well-formed code', 'AAAA-BBBB-CCCC-DDDD'],
    ['a code that is too short', 'ABCD-EFGH'],
    ['characters outside base32', 'ABCD-EFGH-IJKL-MN01'],
    ['an empty string', ''],
  ])('rejects %s and records the failure', async (_case, code) => {
    const response = await recover({ code });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('invalid-recovery-code');
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(await db.select().from(session)).toEqual([]);
    expect(await auditTrail()).toEqual([{ kind: 'login_failed', detail: 'invalid-recovery-code' }]);
    expect(await alertedEvents()).toEqual([]);
  });

  it('rejects a body without a code as a validation error', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/recovery',
      headers: { origin: testAppOrigin },
      payload: {},
    });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
  });

  it('keeps the recovery session away from other routes', async () => {
    const cookie = await recoveryCookie();

    for (const [method, url] of [
      ['GET', '/api/auth/sessions'],
      ['POST', '/api/auth/logout'],
      ['POST', '/api/auth/step-up/options'],
    ] as const) {
      const response = await app.inject({
        method,
        url,
        headers: { origin: testAppOrigin, cookie },
      });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
      expect(errorCodeOf(response)).toBe('recovery-session');
    }
  });

  it('replaces the session of the request and keeps the other sessions', async () => {
    const current = await sessions.create({
      scope: 'full',
      clientKind: 'web',
      userAgent: 'laptop',
      ip: '127.0.0.1',
    });
    const other = await sessions.create({
      scope: 'full',
      clientKind: 'web',
      userAgent: 'phone',
      ip: '127.0.0.1',
    });

    const response = await recover({
      code: firstCode(),
      cookie: `${sessionCookieName}=${current.token}`,
    });

    expect(response.statusCode).toBe(204);
    const remaining = await db.select().from(session);
    expect(remaining.map((row) => row.id)).not.toContain(current.session.id);
    expect(remaining.map((row) => row.id)).toContain(other.session.id);
    expect(remaining.map((row) => row.scope).sort()).toEqual(['full', 'recovery']);
  });

  it('opens the session even when the security alert cannot be stored', async () => {
    await app.close();
    app = createApp(() => Promise.reject(new Error('insert failed')));

    const response = await recover({ code: firstCode() });

    expect(response.statusCode).toBe(204);
    expect(await auditTrail()).toEqual([{ kind: 'recovery_code_used', detail: null }]);
  });
});

type RegistrationRequest = Parameters<TestAuthenticator['register']>[0]['options'];

/** Registers a passkey the way setup does (no session) and stores it. */
const registerPasskey = async (nickname: string): Promise<TestAuthenticator> => {
  const authenticator = createTestAuthenticator();
  const options = await webauthn.registrationOptions({
    userHandle,
    excludeCredentialIds: [],
    sessionId: null,
    now,
  });
  const { credential } = await webauthn.verifyRegistration({
    response: authenticator.register({ options, origin: testAppOrigin }),
    nickname,
    now,
  });
  await db.insert(webauthnCredential).values(credential);
  return authenticator;
};

const recoveryPasskeyRequest = (
  step: 'options' | 'verify',
  { cookie, payload }: { readonly cookie: string; readonly payload?: Record<string, unknown> },
) =>
  app.inject({
    method: 'POST',
    url: `/api/auth/recovery/passkey/${step}`,
    headers: { origin: testAppOrigin, 'user-agent': 'vitest-browser', cookie },
    ...(payload === undefined ? {} : { payload }),
  });

const requestOptions = async (cookie: string) => {
  const response = await recoveryPasskeyRequest('options', { cookie });
  expect(response.statusCode).toBe(200);
  return registrationOptionsSchema.parse(response.json());
};

const verifyPasskey = ({
  cookie,
  authenticator,
  options,
}: {
  readonly cookie: string;
  readonly authenticator: TestAuthenticator;
  readonly options: RegistrationRequest;
}) =>
  recoveryPasskeyRequest('verify', {
    cookie,
    payload: {
      nickname: '  New phone ',
      response: authenticator.register({ options, origin: testAppOrigin }),
    },
  });

const recoverySessionIds = async () =>
  (await db.select().from(session)).filter((row) => row.scope === 'recovery').map((row) => row.id);

const storedCredentialCount = async () => (await credentials.list()).length;

describe('POST /api/auth/recovery/passkey/*', () => {
  it('turns the recovery session into a full session once a new passkey is registered', async () => {
    await registerPasskey('Lost phone');
    const cookie = await recoveryCookie();
    const added = createTestAuthenticator();

    const response = await verifyPasskey({
      cookie,
      authenticator: added,
      options: await requestOptions(cookie),
    });

    expect(response.statusCode).toBe(204);
    const fullCookie = sessionCookieOf(response);
    expect(fullCookie).toMatchObject({ maxAge: fullSessionLifetimeMs / 1000, httpOnly: true });
    const rows = await db.select().from(session);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      scope: 'full',
      tokenHash: hashSessionToken(fullCookie?.value ?? ''),
      expiresAt: new Date(now.getTime() + fullSessionLifetimeMs),
    });
    expect((await credentials.findByCredentialId(added.credentialId))?.nickname).toBe('New phone');
    const trail = await auditTrail();
    expect(trail).toHaveLength(2);
    expect(trail).toEqual(
      expect.arrayContaining([
        { kind: 'recovery_code_used', detail: null },
        { kind: 'passkey_added', detail: 'New phone' },
      ]),
    );
    const alerts = await alertedEvents();
    expect(alerts).toHaveLength(2);
    expect(alerts).toEqual(
      expect.arrayContaining([alertOf('recovery_code_used'), alertOf('passkey_added')]),
    );

    const signedIn = await app.inject({
      method: 'GET',
      url: '/api/auth/sessions',
      headers: { cookie: `${sessionCookieName}=${fullCookie?.value ?? ''}` },
    });
    expect(signedIn.statusCode).toBe(200);
    const reused = await recoveryPasskeyRequest('options', { cookie });
    expect(reused.statusCode).toBe(401);
  });

  it('offers a registration bound to the recovery session that excludes registered passkeys', async () => {
    const registered = await registerPasskey('Lost phone');
    const cookie = await recoveryCookie();

    const options = await requestOptions(cookie);

    expect(options.user.id).toBe(userHandle.toString('base64url'));
    expect(options.excludeCredentials?.map((credential) => credential.id)).toEqual([
      registered.credentialId.toString('base64url'),
    ]);
    const [recoverySessionId] = await recoverySessionIds();
    expect(await db.select().from(webauthnChallenge)).toEqual([
      expect.objectContaining({ kind: 'registration', sessionId: recoverySessionId }),
    ]);
  });

  it.each([
    ['a setup challenge', 'setup'],
    ["another session's challenge", 'other'],
  ] as const)('rejects %s and keeps the recovery session', async (_name, owner) => {
    await registerPasskey('Lost phone');
    const cookie = await recoveryCookie();
    const other = await sessions.create({
      scope: 'full',
      clientKind: 'web',
      userAgent: 'laptop',
      ip: '127.0.0.1',
    });
    const options = await webauthn.registrationOptions({
      userHandle,
      excludeCredentialIds: [],
      sessionId: owner === 'setup' ? null : other.session.id,
      now,
    });

    const response = await verifyPasskey({
      cookie,
      authenticator: createTestAuthenticator(),
      options,
    });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('challenge-expired');
    expect(await storedCredentialCount()).toBe(1);
    expect(await recoverySessionIds()).toHaveLength(1);
    expect(await auditTrail()).toEqual([{ kind: 'recovery_code_used', detail: null }]);
    expect(await alertedEvents()).toEqual([alertOf('recovery_code_used')]);
  });

  it('rejects an expired recovery session with 401', async () => {
    await registerPasskey('Lost phone');
    const cookie = await recoveryCookie();
    const options = await requestOptions(cookie);
    now = new Date(start.getTime() + recoverySessionLifetimeMs);

    const optionsResponse = await recoveryPasskeyRequest('options', { cookie });
    const verifyResponse = await verifyPasskey({
      cookie,
      authenticator: createTestAuthenticator(),
      options,
    });

    for (const response of [optionsResponse, verifyResponse]) {
      expect(response.statusCode).toBe(401);
      expect(errorCodeOf(response)).toBe('unauthorized');
    }
    expect(await storedCredentialCount()).toBe(1);
  });

  it('rejects a passkey that is already registered', async () => {
    const registered = await registerPasskey('Lost phone');
    const cookie = await recoveryCookie();

    const response = await verifyPasskey({
      cookie,
      authenticator: registered,
      options: await requestOptions(cookie),
    });

    expect(response.statusCode).toBe(409);
    expect(errorCodeOf(response)).toBe('passkey-already-registered');
    expect(await storedCredentialCount()).toBe(1);
    expect(await db.select().from(session)).toEqual([]);
    expect(await alertedEvents()).toEqual([alertOf('recovery_code_used')]);
  });

  it('opens the full session even when the security alert cannot be stored', async () => {
    await app.close();
    app = createApp(() => Promise.reject(new Error('insert failed')));
    const cookie = await recoveryCookie();

    const response = await verifyPasskey({
      cookie,
      authenticator: createTestAuthenticator(),
      options: await requestOptions(cookie),
    });

    expect(response.statusCode).toBe(204);
    expect(sessionCookieOf(response)).toMatchObject({ maxAge: fullSessionLifetimeMs / 1000 });
    expect(await storedCredentialCount()).toBe(1);
  });
});

/** A full session's cookie header; `steppedUp` opens its step-up window. */
const fullSessionCookie = async ({ steppedUp }: { readonly steppedUp: boolean }) => {
  const issued = await sessions.create({
    scope: 'full',
    clientKind: 'web',
    userAgent: 'laptop',
    ip: '127.0.0.1',
  });
  if (steppedUp) {
    await sessions.elevate(issued.session.id);
  }
  return `${sessionCookieName}=${issued.token}`;
};

const regenerate = (cookie: string) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/recovery-codes',
    headers: { origin: testAppOrigin, 'user-agent': 'vitest-browser', cookie },
  });

const storedCodeHashes = async () =>
  (await db.select({ codeHash: recoveryCode.codeHash }).from(recoveryCode)).map(({ codeHash }) =>
    codeHash.toString('hex'),
  );

describe('POST /api/auth/recovery-codes', () => {
  it('replaces the old batch with 10 new codes once the session is stepped up', async () => {
    const cookie = await fullSessionCookie({ steppedUp: true });

    const response = await regenerate(cookie);

    expect(response.statusCode).toBe(200);
    const { recoveryCodes: newCodes } = recoveryCodesResponseSchema.parse(response.json());
    expect(new Set(newCodes).size).toBe(10);
    expect(newCodes).not.toEqual(expect.arrayContaining([firstCode()]));
    const expectedHashes = newCodes.map((code) => {
      const normalized = normalizeRecoveryCode(code);
      if (normalized === undefined) {
        throw new Error(`not a recovery code: ${code}`);
      }
      return hashRecoveryCode(normalized).toString('hex');
    });
    expect((await storedCodeHashes()).sort()).toEqual(expectedHashes.sort());
    expect(await auditTrail()).toEqual([{ kind: 'recovery_codes_regenerated', detail: null }]);
    expect(await alertedEvents()).toEqual([alertOf('recovery_codes_regenerated')]);
  });

  it('invalidates the old codes and lets a new code sign in', async () => {
    const response = await regenerate(await fullSessionCookie({ steppedUp: true }));
    const [newCode] = recoveryCodesResponseSchema.parse(response.json()).recoveryCodes;

    const oldCode = await recover({ code: firstCode() });
    const fresh = await recover({ code: newCode ?? '' });

    expect(oldCode.statusCode).toBe(400);
    expect(errorCodeOf(oldCode)).toBe('invalid-recovery-code');
    expect(fresh.statusCode).toBe(204);
  });

  it('also drops codes that were already used', async () => {
    expect((await recover({ code: firstCode() })).statusCode).toBe(204);

    const response = await regenerate(await fullSessionCookie({ steppedUp: true }));

    expect(response.statusCode).toBe(200);
    const rows = await db.select().from(recoveryCode);
    expect(rows).toHaveLength(10);
    expect(rows.every((row) => row.usedAt === null)).toBe(true);
  });

  it('requires step-up and keeps the old codes without it', async () => {
    const before = await storedCodeHashes();

    const response = await regenerate(await fullSessionCookie({ steppedUp: false }));

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('step-up-required');
    expect(await storedCodeHashes()).toEqual(before);
    expect(await auditTrail()).toEqual([]);
    expect(await alertedEvents()).toEqual([]);
  });

  it('refuses a recovery session', async () => {
    const cookie = await recoveryCookie();

    const response = await regenerate(cookie);

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('recovery-session');
  });

  it('returns the new codes even when the security alert cannot be stored', async () => {
    await app.close();
    app = createApp(() => Promise.reject(new Error('insert failed')));

    const response = await regenerate(await fullSessionCookie({ steppedUp: true }));

    expect(response.statusCode).toBe(200);
    expect(await auditTrail()).toEqual([{ kind: 'recovery_codes_regenerated', detail: null }]);
  });
});

describe('GET /api/auth/recovery-codes', () => {
  const remaining = async (cookie: string) => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/recovery-codes',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    return recoveryCodeStatusResponseSchema.parse(response.json()).remaining;
  };

  it('counts the unused codes, without step-up', async () => {
    const cookie = await fullSessionCookie({ steppedUp: false });

    expect(await remaining(cookie)).toBe(10);
  });

  it('drops after a code is used and is back at 10 after regeneration', async () => {
    expect((await recover({ code: firstCode() })).statusCode).toBe(204);
    const cookie = await fullSessionCookie({ steppedUp: true });

    expect(await remaining(cookie)).toBe(9);
    expect((await regenerate(cookie)).statusCode).toBe(200);
    expect(await remaining(cookie)).toBe(10);
  });

  it('answers 0 when no codes are stored', async () => {
    await db.delete(recoveryCode);

    expect(await remaining(await fullSessionCookie({ steppedUp: false }))).toBe(0);
  });

  it('requires a full session', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/auth/recovery-codes' });
    expect(anonymous.statusCode).toBe(401);

    const refused = await app.inject({
      method: 'GET',
      url: '/api/auth/recovery-codes',
      headers: { cookie: await recoveryCookie() },
    });
    expect(refused.statusCode).toBe(403);
    expect(errorCodeOf(refused)).toBe('recovery-session');
  });
});
