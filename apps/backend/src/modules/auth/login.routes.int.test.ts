import { authenticationOptionsSchema, errorResponseSchema } from '@projectu/core-schemas';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import {
  createTestAuthenticator,
  type TestAuthenticator,
} from '../../../test/webauthn-authenticator.ts';
import {
  authEvent,
  session,
  webauthnChallenge,
  webauthnCredential,
} from '../../db/schema/index.ts';
import { sessionCookieName } from '../../plugins/auth.ts';
import { createAuthEventWriter } from './auth-event.ts';
import { createChallengeRepository } from './challenge.repository.ts';
import { createCredentialRepository } from './credential.repository.ts';
import { createSessionRepository } from './session.repository.ts';
import { createSessionService, hashSessionToken } from './session.service.ts';
import { createWebAuthnService, generateUserHandle } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

const now = new Date('2026-03-01T12:00:00Z');
const clock = () => now;

const webauthn = createWebAuthnService({
  appOrigin: testAppOrigin,
  rpId: new URL(testAppOrigin).hostname,
  rpName: 'Dashboard',
  challenges: createChallengeRepository(db),
  credentials: createCredentialRepository(db),
});
const sessions = createSessionService({ repository: createSessionRepository(db), clock });

const createApp = () =>
  buildTestApp({
    sessions,
    login: { webauthn, authEvents: createAuthEventWriter(db), clock },
  });

let app = createApp();

beforeEach(async () => {
  await db.delete(webauthnCredential);
  await db.delete(webauthnChallenge);
  await db.delete(session);
  await db.delete(authEvent);
  app = createApp();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

/** Registers a passkey through the service, as setup would, and stores it. */
const registerPasskey = async (nickname = 'iPhone'): Promise<TestAuthenticator> => {
  const authenticator = createTestAuthenticator();
  const options = await webauthn.registrationOptions({
    userHandle: generateUserHandle(),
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

const post = (
  path: 'options' | 'verify',
  {
    payload,
    cookie,
  }: { readonly payload?: Record<string, unknown>; readonly cookie?: string } = {},
) =>
  app.inject({
    method: 'POST',
    url: `/api/auth/login/${path}`,
    headers: {
      origin: testAppOrigin,
      'user-agent': 'vitest-browser',
      ...(cookie === undefined ? {} : { cookie }),
    },
    ...(payload === undefined ? {} : { payload }),
  });

const requestOptions = async () => {
  const response = await post('options');
  expect(response.statusCode).toBe(200);
  return authenticationOptionsSchema.parse(response.json());
};

const sessionCookieOf = (response: LightMyRequestResponse) =>
  response.cookies.find((entry) => entry.name === sessionCookieName);

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

describe('POST /api/auth/login/*', () => {
  it('offers discoverable passkeys with user verification and no credential list', async () => {
    const response = await post('options');
    expect(response.statusCode).toBe(200);
    const { challenge, ...rest } = authenticationOptionsSchema.parse(response.json());
    expect(Buffer.from(challenge, 'base64url')).toHaveLength(32);
    expect(rest).toEqual({
      rpId: new URL(testAppOrigin).hostname,
      timeout: 5 * 60_000,
      userVerification: 'required',
    });
  });

  it('signs in with a registered passkey and creates a full session', async () => {
    const authenticator = await registerPasskey('Laptop');
    const options = await requestOptions();

    const response = await post('verify', {
      payload: { response: authenticator.authenticate({ options, origin: testAppOrigin }) },
    });

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    const cookie = sessionCookieOf(response);
    expect(cookie).toMatchObject({
      path: '/',
      maxAge: 30 * 24 * 3600,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    });
    const rows = await db.select().from(session);
    expect(rows).toEqual([
      expect.objectContaining({ scope: 'full', userAgent: 'vitest-browser', createdAt: now }),
    ]);
    expect(rows[0]?.tokenHash).toEqual(hashSessionToken(cookie?.value ?? ''));
    expect(await db.select().from(authEvent)).toEqual([
      expect.objectContaining({ kind: 'login_succeeded', detail: 'Laptop' }),
    ]);

    // The auth hook accepts the new cookie: an unknown URL answers 404 instead of 401.
    const signedIn = await app.inject({
      method: 'GET',
      url: '/api/unknown',
      headers: { cookie: `${sessionCookieName}=${cookie?.value ?? ''}` },
    });
    expect(signedIn.statusCode).toBe(404);
  });

  it('rotates the session the request already carried', async () => {
    const authenticator = await registerPasskey();
    const previous = await sessions.create({
      scope: 'full',
      clientKind: 'web',
      userAgent: 'old',
      ip: '127.0.0.1',
    });
    const kept = await sessions.create({
      scope: 'full',
      clientKind: 'web',
      userAgent: 'other device',
      ip: '127.0.0.1',
    });

    const response = await post('verify', {
      payload: {
        response: authenticator.authenticate({
          options: await requestOptions(),
          origin: testAppOrigin,
        }),
      },
      cookie: `${sessionCookieName}=${previous.token}`,
    });

    expect(response.statusCode).toBe(204);
    const newToken = sessionCookieOf(response)?.value ?? '';
    expect(newToken).not.toBe(previous.token);
    expect(await sessions.authenticate(previous.token)).toBeUndefined();
    expect(await sessions.authenticate(newToken)).toBeDefined();
    expect(await sessions.authenticate(kept.token)).toBeDefined();
  });

  it('rejects an unknown passkey, records the failure and creates no session', async () => {
    await registerPasskey();
    const stranger = createTestAuthenticator();
    stranger.register({
      options: await webauthn.registrationOptions({
        userHandle: generateUserHandle(),
        excludeCredentialIds: [],
        sessionId: null,
        now,
      }),
      origin: testAppOrigin,
    });

    const response = await post('verify', {
      payload: {
        response: stranger.authenticate({ options: await requestOptions(), origin: testAppOrigin }),
      },
    });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('unknown-passkey');
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(await db.select().from(session)).toEqual([]);
    expect(await db.select().from(authEvent)).toEqual([
      expect.objectContaining({ kind: 'login_failed', detail: 'unknown-passkey' }),
    ]);
  });

  it('rejects a reused challenge', async () => {
    const authenticator = await registerPasskey();
    const options = await requestOptions();
    const first = await post('verify', {
      payload: { response: authenticator.authenticate({ options, origin: testAppOrigin }) },
    });
    expect(first.statusCode).toBe(204);

    const replayed = await post('verify', {
      payload: { response: authenticator.authenticate({ options, origin: testAppOrigin }) },
    });
    expect(replayed.statusCode).toBe(400);
    expect(errorCodeOf(replayed)).toBe('challenge-expired');
    expect(await db.select().from(session)).toHaveLength(1);
  });

  it('rejects a step-up challenge of a signed-in session', async () => {
    const authenticator = await registerPasskey();
    const { session: signedIn } = await sessions.create({
      scope: 'full',
      clientKind: 'web',
      userAgent: 'vitest',
      ip: '127.0.0.1',
    });
    const options = await webauthn.authenticationOptions({ sessionId: signedIn.id, now });

    const response = await post('verify', {
      payload: { response: authenticator.authenticate({ options, origin: testAppOrigin }) },
    });
    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('challenge-expired');
    expect(await db.select().from(session)).toHaveLength(1);
  });

  it('rejects a malformed body without consuming anything', async () => {
    const response = await post('verify', { payload: { response: { id: 'AAEC' } } });
    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await db.select().from(authEvent)).toEqual([]);
  });
});
