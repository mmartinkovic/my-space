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
  recoveryCode,
  session,
  webauthnChallenge,
  webauthnCredential,
} from '../../db/schema/index.ts';
import { sessionCookieName } from '../../plugins/auth.ts';
import { createAuthEventWriter } from './auth-event.ts';
import { createChallengeRepository } from './challenge.repository.ts';
import { createCredentialRepository } from './credential.repository.ts';
import { hashRecoveryCode, normalizeRecoveryCode } from './recovery-codes.ts';
import { createSessionRepository } from './session.repository.ts';
import { createSessionService, hashSessionToken } from './session.service.ts';
import { createSetupRepository } from './setup.repository.ts';
import { createWebAuthnService } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

const setupToken = 'S'.repeat(43);
const now = new Date('2026-03-01T12:00:00Z');
const clock = () => now;

const createApp = ({ withToken = true }: { readonly withToken?: boolean } = {}) =>
  buildTestApp({
    sessions: createSessionService({ repository: createSessionRepository(db), clock }),
    setup: withToken
      ? {
          setupToken,
          repository: createSetupRepository(db),
          webauthn: createWebAuthnService({
            appOrigin: testAppOrigin,
            rpId: new URL(testAppOrigin).hostname,
            rpName: 'Dashboard',
            challenges: createChallengeRepository(db),
            credentials: createCredentialRepository(db),
          }),
          authEvents: createAuthEventWriter(db),
          clock,
        }
      : { setupToken: undefined },
  });

let app = createApp();

beforeEach(async () => {
  await db.delete(webauthnCredential);
  await db.delete(recoveryCode);
  await db.delete(webauthnChallenge);
  await db.delete(session);
  await db.delete(authEvent);
  await db.update(appSettings).set({ webauthnUserHandle: null });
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

const requestOptions = async () => {
  const response = await post('options', { setupToken });
  expect(response.statusCode).toBe(200);
  return registrationOptionsSchema.parse(response.json());
};

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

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

  it('answers 404 when SETUP_TOKEN is not configured', async () => {
    await app.close();
    app = createApp({ withToken: false });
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
