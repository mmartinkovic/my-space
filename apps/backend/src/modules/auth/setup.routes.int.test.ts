import {
  errorResponseSchema,
  registrationOptionsSchema,
  setupVerifyResponseSchema,
} from '@projectu/core-schemas';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestAuthenticator } from '../../../test/webauthn-authenticator.ts';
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
import { hashRecoveryCode, normalizeRecoveryCode } from './recovery-codes.ts';
import { hashSetupToken, resetAuth } from './reset.ts';
import type { SecurityAlertSender } from './security-alert.ts';
import { createSessionRepository } from './session.repository.ts';
import { createSessionService, hashSessionToken } from './session.service.ts';
import { createSetupRepository } from './setup.repository.ts';
import { createWebAuthnService } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

const setupToken = 'S'.repeat(43);
const now = new Date('2026-03-01T12:00:00Z');
const clock = () => now;

const createApp = ({
  enabled = true,
  withEnvToken = true,
  securityAlerts = createSecurityAlertSender(db),
}: {
  readonly enabled?: boolean;
  readonly withEnvToken?: boolean;
  readonly securityAlerts?: SecurityAlertSender;
} = {}) =>
  buildTestApp({
    sessions: createSessionService({ repository: createSessionRepository(db), clock }),
    setup: enabled
      ? {
          enabled: true,
          envSetupToken: withEnvToken ? setupToken : undefined,
          repository: createSetupRepository(db),
          webauthn: createWebAuthnService({
            appOrigin: testAppOrigin,
            rpId: new URL(testAppOrigin).hostname,
            rpName: 'Dashboard',
            challenges: createChallengeRepository(db),
            credentials: createCredentialRepository(db),
          }),
          authEvents: createAuthEventWriter(db),
          securityAlerts,
          clock,
        }
      : { enabled: false },
  });

let app = createApp();

beforeEach(async () => {
  await db.delete(webauthnCredential);
  await db.delete(recoveryCode);
  await db.delete(webauthnChallenge);
  await db.delete(session);
  await db.delete(authEvent);
  await db.delete(notification);
  await db
    .update(appSettings)
    .set({ webauthnUserHandle: null, setupTokenHash: null, setupTokenExpiresAt: null });
  app = createApp();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

const post = (path: 'options' | 'verify', payload: Record<string, unknown>) =>
  app.inject({
    method: 'POST',
    url: `/api/auth/setup/${path}`,
    headers: { origin: testAppOrigin, 'user-agent': 'vitest-browser' },
    payload,
  });

const requestOptions = async (token = setupToken) => {
  const response = await post('options', { setupToken: token });
  expect(response.statusCode).toBe(200);
  return registrationOptionsSchema.parse(response.json());
};

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

/** The security events the owner is notified about. */
const alertedEvents = async () =>
  (await db.select({ params: notification.params }).from(notification)).map(({ params }) => params);
const alertOf = (authEvent: AuthEventKind) => ({ reason: 'security_event', authEvent });

const hashOf = (code: string) => {
  const normalized = normalizeRecoveryCode(code);
  if (normalized === undefined) {
    throw new Error(`not a recovery code: ${code}`);
  }
  return hashRecoveryCode(normalized);
};

const sortedHex = (buffers: readonly Buffer[]) =>
  buffers.map((buffer) => buffer.toString('hex')).sort();

/** Runs the whole ceremony with a fresh authenticator and returns the verify response. */
const completeSetup = async (nickname = 'iPhone') => {
  const options = await requestOptions();
  const authenticator = createTestAuthenticator();
  return post('verify', {
    setupToken,
    nickname,
    response: authenticator.register({ options, origin: testAppOrigin }),
  });
};

describe('POST /api/auth/setup/*', () => {
  it('registers the first passkey, returns 10 recovery codes once and signs in', async () => {
    const options = await requestOptions();
    const authenticator = createTestAuthenticator();
    const response = await post('verify', {
      setupToken,
      nickname: '  Laptop  ',
      response: authenticator.register({ options, origin: testAppOrigin }),
    });

    expect(response.statusCode).toBe(200);
    const { recoveryCodes } = setupVerifyResponseSchema.parse(response.json());
    expect(new Set(recoveryCodes).size).toBe(10);

    const storedCodes = await db.select().from(recoveryCode);
    expect(sortedHex(storedCodes.map((row) => row.codeHash))).toEqual(
      sortedHex(recoveryCodes.map(hashOf)),
    );
    const storedBytes = JSON.stringify(storedCodes);
    expect(recoveryCodes.some((code) => storedBytes.includes(code.replaceAll('-', '')))).toBe(
      false,
    );

    const credentials = await db.select().from(webauthnCredential);
    expect(credentials).toEqual([
      expect.objectContaining({ credentialId: authenticator.credentialId, nickname: 'Laptop' }),
    ]);

    const [settings] = await db
      .select({ userHandle: appSettings.webauthnUserHandle })
      .from(appSettings)
      .where(eq(appSettings.id, 1));
    expect(settings?.userHandle?.toString('base64url')).toBe(options.user.id);

    const cookie = response.cookies.find((entry) => entry.name === sessionCookieName);
    expect(cookie).toMatchObject({
      path: '/',
      maxAge: 30 * 24 * 3600,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    });
    const sessions = await db.select().from(session);
    expect(sessions).toEqual([
      expect.objectContaining({ scope: 'full', userAgent: 'vitest-browser', createdAt: now }),
    ]);
    expect(sessions[0]?.tokenHash).toEqual(hashSessionToken(cookie?.value ?? ''));

    expect(await db.select().from(authEvent)).toEqual([
      expect.objectContaining({
        kind: 'setup_completed',
        userAgent: 'vitest-browser',
        detail: 'Laptop',
      }),
    ]);
    expect(await alertedEvents()).toEqual([alertOf('setup_completed')]);
  });

  it('completes even when the security alert cannot be stored', async () => {
    await app.close();
    app = createApp({ securityAlerts: () => Promise.reject(new Error('insert failed')) });

    const response = await completeSetup();

    expect(response.statusCode).toBe(200);
    expect(setupVerifyResponseSchema.parse(response.json()).recoveryCodes).toHaveLength(10);
    expect(response.cookies.find((entry) => entry.name === sessionCookieName)?.value).toBeDefined();
    expect(await db.select().from(webauthnCredential)).toHaveLength(1);
  });

  it('keeps one WebAuthn user handle across options requests', async () => {
    const first = await requestOptions();
    const second = await requestOptions();
    expect(second.user.id).toBe(first.user.id);
    expect(second.challenge).not.toBe(first.challenge);
  });

  it('rejects a wrong setup token with 401 on both routes', async () => {
    const options = await post('options', { setupToken: 'wrong' });
    expect(options.statusCode).toBe(401);
    expect(errorCodeOf(options)).toBe('invalid-setup-token');

    const validOptions = await requestOptions();
    const verify = await post('verify', {
      setupToken: `${setupToken}x`,
      nickname: 'iPhone',
      response: createTestAuthenticator().register({
        options: validOptions,
        origin: testAppOrigin,
      }),
    });
    expect(verify.statusCode).toBe(401);
    expect(await db.select().from(webauthnCredential)).toEqual([]);
    expect(await alertedEvents()).toEqual([]);
  });

  it('answers 404 once a passkey exists', async () => {
    const lateOptions = await requestOptions();
    expect((await completeSetup()).statusCode).toBe(200);

    const options = await post('options', { setupToken });
    expect(options.statusCode).toBe(404);
    expect(errorCodeOf(options)).toBe('setup-unavailable');
    const verify = await post('verify', {
      setupToken,
      nickname: 'Second',
      response: createTestAuthenticator().register({
        options: lateOptions,
        origin: testAppOrigin,
      }),
    });
    expect(verify.statusCode).toBe(404);
    expect(await db.select().from(webauthnCredential)).toHaveLength(1);
  });

  it.each([
    ['setup is disabled (no api role)', { enabled: false }],
    ['neither SETUP_TOKEN nor a reset token exists', { withEnvToken: false }],
  ])('answers 404 when %s', async (_case, appOptions) => {
    await app.close();
    app = createApp(appOptions);
    const response = await post('options', { setupToken });
    expect(response.statusCode).toBe(404);
    expect(errorCodeOf(response)).toBe('setup-unavailable');
  });

  it('rejects a challenge that was already used by a failed attempt', async () => {
    const options = await requestOptions();
    const authenticator = createTestAuthenticator();
    const failed = await post('verify', {
      setupToken,
      nickname: 'iPhone',
      response: authenticator.register({ options, origin: 'https://evil.example.test' }),
    });
    expect(failed.statusCode).toBe(400);
    expect(errorCodeOf(failed)).toBe('passkey-verification-failed');

    const retried = await post('verify', {
      setupToken,
      nickname: 'iPhone',
      response: authenticator.register({ options, origin: testAppOrigin }),
    });
    expect(retried.statusCode).toBe(400);
    expect(errorCodeOf(retried)).toBe('challenge-expired');
    expect(await db.select().from(webauthnCredential)).toEqual([]);
    expect(await alertedEvents()).toEqual([]);
  });

  it('lets only one of two concurrent setups complete', async () => {
    const [firstOptions, secondOptions] = [await requestOptions(), await requestOptions()];
    const responses = await Promise.all(
      [firstOptions, secondOptions].map((options) =>
        post('verify', {
          setupToken,
          nickname: 'iPhone',
          response: createTestAuthenticator().register({ options, origin: testAppOrigin }),
        }),
      ),
    );

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 404]);
    expect(await db.select().from(webauthnCredential)).toHaveLength(1);
    expect(await db.select().from(recoveryCode)).toHaveLength(10);
    expect(await db.select().from(session)).toHaveLength(1);
    expect(await alertedEvents()).toEqual([alertOf('setup_completed')]);
  });

  it('rejects an empty nickname before verifying anything', async () => {
    const options = await requestOptions();
    const response = await post('verify', {
      setupToken,
      nickname: '   ',
      response: createTestAuthenticator().register({ options, origin: testAppOrigin }),
    });
    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await db.select().from(webauthnChallenge)).toHaveLength(1);
  });
});

describe('POST /api/auth/setup/* after auth:reset', () => {
  const minutes = (count: number) => count * 60 * 1000;

  /** Runs `auth:reset` as if `ago` milliseconds before the request clock. */
  const reset = async (ago = 0) =>
    (await resetAuth({ db, now: new Date(now.getTime() - ago) })).setupToken;

  const setupWith = async ({
    token,
    origin = testAppOrigin,
  }: {
    readonly token: string;
    readonly origin?: string;
  }) => {
    const options = await requestOptions(token);
    return post('verify', {
      setupToken: token,
      nickname: 'New phone',
      response: createTestAuthenticator().register({ options, origin }),
    });
  };

  const storedSetupToken = async () => {
    const [settings] = await db
      .select({
        setupTokenHash: appSettings.setupTokenHash,
        setupTokenExpiresAt: appSettings.setupTokenExpiresAt,
      })
      .from(appSettings)
      .where(eq(appSettings.id, 1));
    return settings;
  };

  it('opens setup with the reset token, without SETUP_TOKEN, and clears the token', async () => {
    expect((await completeSetup()).statusCode).toBe(200);
    const resetToken = await reset();
    await app.close();
    app = createApp({ withEnvToken: false });

    const response = await setupWith({ token: resetToken });

    expect(response.statusCode).toBe(200);
    expect(setupVerifyResponseSchema.parse(response.json()).recoveryCodes).toHaveLength(10);
    expect(await db.select().from(webauthnCredential)).toEqual([
      expect.objectContaining({ nickname: 'New phone' }),
    ]);
    expect(await storedSetupToken()).toEqual({ setupTokenHash: null, setupTokenExpiresAt: null });
    expect(response.cookies.find((entry) => entry.name === sessionCookieName)?.value).toBeDefined();
  });

  it('closes setup again once the reset token was used', async () => {
    const resetToken = await reset();
    expect((await setupWith({ token: resetToken })).statusCode).toBe(200);

    for (const token of [resetToken, setupToken]) {
      const response = await post('options', { setupToken: token });
      expect(response.statusCode).toBe(404);
      expect(errorCodeOf(response)).toBe('setup-unavailable');
    }
  });

  it.each([
    ['expired 1 minute ago', minutes(16)],
    ['expiring at this instant', minutes(15)],
  ])('rejects a reset token %s with 401', async (_case, ago) => {
    const resetToken = await reset(ago);
    const response = await post('options', { setupToken: resetToken });
    expect(response.statusCode).toBe(401);
    expect(errorCodeOf(response)).toBe('invalid-setup-token');
  });

  it.each([
    ['valid', 0],
    ['expired', minutes(16)],
  ])('rejects SETUP_TOKEN while a %s reset token is stored', async (_case, ago) => {
    await reset(ago);
    const response = await post('options', { setupToken });
    expect(response.statusCode).toBe(401);
    expect(errorCodeOf(response)).toBe('invalid-setup-token');
  });

  it('rejects the token of an earlier reset', async () => {
    const earlierToken = await reset(minutes(1));
    const options = await requestOptions(earlierToken);
    const laterToken = await reset();

    const verify = await post('verify', {
      setupToken: earlierToken,
      nickname: 'iPhone',
      response: createTestAuthenticator().register({ options, origin: testAppOrigin }),
    });
    expect(verify.statusCode).toBe(401);
    expect(errorCodeOf(verify)).toBe('invalid-setup-token');
    expect(await db.select().from(webauthnCredential)).toEqual([]);
    expect((await setupWith({ token: laterToken })).statusCode).toBe(200);
  });

  it('keeps the reset token after a failed verification', async () => {
    const resetToken = await reset();
    const failed = await setupWith({ token: resetToken, origin: 'https://evil.example.test' });
    expect(failed.statusCode).toBe(400);
    expect((await storedSetupToken())?.setupTokenHash).toEqual(hashSetupToken(resetToken));

    expect((await setupWith({ token: resetToken })).statusCode).toBe(200);
  });
});
