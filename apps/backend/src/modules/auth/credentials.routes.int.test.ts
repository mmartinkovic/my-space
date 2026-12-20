import { randomUUID } from 'node:crypto';
import {
  errorResponseSchema,
  passkeyListResponseSchema,
  passkeySchema,
  registrationOptionsSchema,
} from '@projectu/core-schemas';
import { eq } from 'drizzle-orm';
import type { HTTPMethods, LightMyRequestResponse } from 'fastify';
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
  session,
  webauthnChallenge,
  webauthnCredential,
} from '../../db/schema/index.ts';
import { sessionCookieName } from '../../plugins/auth.ts';
import { createSecurityAlertSender } from '../notifications/system.ts';
import { createAuthEventWriter, type AuthEventKind } from './auth-event.ts';
import { createChallengeRepository } from './challenge.repository.ts';
import { createCredentialRepository } from './credential.repository.ts';
import type { SecurityAlertSender } from './security-alert.ts';
import { createSessionRepository } from './session.repository.ts';
import { createSessionService, type SessionScope } from './session.service.ts';
import { createWebAuthnService, generateUserHandle } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

const start = new Date('2026-03-01T12:00:00Z');
let now = start;
const clock = () => now;

const credentials = createCredentialRepository(db);
const webauthn = createWebAuthnService({
  appOrigin: testAppOrigin,
  rpId: new URL(testAppOrigin).hostname,
  rpName: 'Dashboard',
  challenges: createChallengeRepository(db),
  credentials,
});
const sessions = createSessionService({ repository: createSessionRepository(db), clock });

const createApp = (securityAlerts: SecurityAlertSender = createSecurityAlertSender(db)) =>
  buildTestApp({
    sessions,
    passkeys: {
      webauthn,
      credentials,
      authEvents: createAuthEventWriter(db),
      securityAlerts,
      clock,
    },
  });

let app = createApp();
let userHandle = generateUserHandle();

beforeEach(async () => {
  await db.delete(webauthnCredential);
  await db.delete(webauthnChallenge);
  await db.delete(session);
  await db.delete(authEvent);
  await db.delete(notification);
  userHandle = generateUserHandle();
  await db.update(appSettings).set({ webauthnUserHandle: userHandle });
  now = start;
  app = createApp();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

/** Registers a passkey the way setup does (no session) and stores it. */
const registerPasskey = async (nickname: string) => {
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
  const [row] = await db.insert(webauthnCredential).values(credential).returning();
  if (row === undefined) {
    throw new Error('credential insert returned no row');
  }
  return { authenticator, row };
};

const signIn = async ({
  scope = 'full',
  steppedUp = false,
}: { readonly scope?: SessionScope; readonly steppedUp?: boolean } = {}) => {
  const issued = await sessions.create({
    scope,
    clientKind: 'web',
    userAgent: 'vitest',
    ip: '127.0.0.1',
  });
  if (steppedUp) {
    await sessions.elevate(issued.session.id);
  }
  return { id: issued.session.id, cookie: `${sessionCookieName}=${issued.token}` };
};

const send = (
  method: HTTPMethods,
  url: string,
  { cookie, payload }: { readonly cookie: string; readonly payload?: Record<string, unknown> },
) =>
  app.inject({
    method,
    url,
    headers: { origin: testAppOrigin, cookie },
    ...(payload === undefined ? {} : { payload }),
  });

const requestOptions = async (cookie: string) => {
  const response = await send('POST', '/api/auth/passkeys/options', { cookie });
  expect(response.statusCode).toBe(200);
  return registrationOptionsSchema.parse(response.json());
};

const verifyAdd = ({
  cookie,
  authenticator,
  options,
  nickname = 'YubiKey',
}: {
  readonly cookie: string;
  readonly authenticator: TestAuthenticator;
  readonly options: Parameters<TestAuthenticator['register']>[0]['options'];
  readonly nickname?: string;
}) =>
  send('POST', '/api/auth/passkeys/verify', {
    cookie,
    payload: { nickname, response: authenticator.register({ options, origin: testAppOrigin }) },
  });

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

/** Alphabetical: passkeys registered in the same instant have no defined order. */
const storedNicknames = async () =>
  (await credentials.list())
    .map((credential) => credential.nickname)
    .toSorted((left, right) => left.localeCompare(right, 'en'));

const auditLog = () =>
  db.select({ kind: authEvent.kind, detail: authEvent.detail }).from(authEvent);

/** The security events the owner is notified about. */
const alertedEvents = async () =>
  (await db.select({ params: notification.params }).from(notification)).map(({ params }) => params);
const alertOf = (authEvent: AuthEventKind) => ({ reason: 'security_event', authEvent });

describe('GET /api/auth/passkeys', () => {
  it('lists the passkeys oldest first', async () => {
    const { row: iphone } = await registerPasskey('iPhone');
    now = new Date(start.getTime() + 60_000);
    const { row: laptop } = await registerPasskey('Laptop');
    await db
      .update(webauthnCredential)
      .set({ lastUsedAt: now })
      .where(eq(webauthnCredential.id, iphone.id));
    const signedIn = await signIn();

    const response = await send('GET', '/api/auth/passkeys', { cookie: signedIn.cookie });

    expect(response.statusCode).toBe(200);
    expect(passkeyListResponseSchema.parse(response.json())).toEqual({
      passkeys: [
        {
          id: iphone.id,
          nickname: 'iPhone',
          deviceType: 'singleDevice',
          backedUp: false,
          createdAt: start.toISOString(),
          lastUsedAt: now.toISOString(),
        },
        {
          id: laptop.id,
          nickname: 'Laptop',
          deviceType: 'singleDevice',
          backedUp: false,
          createdAt: now.toISOString(),
          lastUsedAt: null,
        },
      ],
    });
  });

  it('refuses a recovery session', async () => {
    const recovery = await signIn({ scope: 'recovery' });

    const response = await send('GET', '/api/auth/passkeys', { cookie: recovery.cookie });

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('recovery-session');
  });
});

describe('POST /api/auth/passkeys/*', () => {
  it('needs a step-up for the options', async () => {
    await registerPasskey('iPhone');
    const signedIn = await signIn();

    const response = await send('POST', '/api/auth/passkeys/options', { cookie: signedIn.cookie });

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('step-up-required');
    expect(await db.select().from(webauthnChallenge)).toEqual([]);
  });

  it('needs a step-up for the verification', async () => {
    await registerPasskey('iPhone');
    const signedIn = await signIn();
    const options = await webauthn.registrationOptions({
      userHandle,
      excludeCredentialIds: [],
      sessionId: signedIn.id,
      now,
    });

    const response = await verifyAdd({
      cookie: signedIn.cookie,
      authenticator: createTestAuthenticator(),
      options,
    });

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('step-up-required');
    expect(await storedNicknames()).toEqual(['iPhone']);
    expect(await alertedEvents()).toEqual([]);
  });

  it('offers a registration bound to the session that excludes registered passkeys', async () => {
    const { authenticator } = await registerPasskey('iPhone');
    const signedIn = await signIn({ steppedUp: true });

    const options = await requestOptions(signedIn.cookie);

    expect(options.user.id).toBe(userHandle.toString('base64url'));
    expect(options.excludeCredentials?.map((credential) => credential.id)).toEqual([
      authenticator.credentialId.toString('base64url'),
    ]);
    expect(await db.select().from(webauthnChallenge)).toEqual([
      expect.objectContaining({ kind: 'registration', sessionId: signedIn.id }),
    ]);
  });

  it('adds a passkey within the step-up window', async () => {
    await registerPasskey('iPhone');
    const signedIn = await signIn({ steppedUp: true });
    const added = createTestAuthenticator();

    const response = await verifyAdd({
      cookie: signedIn.cookie,
      authenticator: added,
      options: await requestOptions(signedIn.cookie),
      nickname: '  YubiKey  ',
    });

    expect(response.statusCode).toBe(201);
    const passkey = passkeySchema.parse(response.json());
    expect(passkey).toMatchObject({
      nickname: 'YubiKey',
      createdAt: start.toISOString(),
      lastUsedAt: null,
    });
    const stored = await credentials.findByCredentialId(added.credentialId);
    expect(stored?.id).toBe(passkey.id);
    expect(await storedNicknames()).toEqual(['iPhone', 'YubiKey']);
    expect(await auditLog()).toEqual([{ kind: 'passkey_added', detail: 'YubiKey' }]);
    expect(await alertedEvents()).toEqual([alertOf('passkey_added')]);
  });

  it('adds the passkey even when the security alert cannot be stored', async () => {
    await app.close();
    app = createApp(() => Promise.reject(new Error('insert failed')));
    await registerPasskey('iPhone');
    const signedIn = await signIn({ steppedUp: true });

    const response = await verifyAdd({
      cookie: signedIn.cookie,
      authenticator: createTestAuthenticator(),
      options: await requestOptions(signedIn.cookie),
    });

    expect(response.statusCode).toBe(201);
    expect(passkeySchema.parse(response.json()).nickname).toBe('YubiKey');
    expect(await storedNicknames()).toEqual(['iPhone', 'YubiKey']);
    expect(await auditLog()).toEqual([{ kind: 'passkey_added', detail: 'YubiKey' }]);
  });

  it.each([
    ['a setup challenge', null],
    ["another session's challenge", 'other'],
  ] as const)('rejects %s', async (_name, owner) => {
    await registerPasskey('iPhone');
    const signedIn = await signIn({ steppedUp: true });
    const other = await signIn();
    const options = await webauthn.registrationOptions({
      userHandle,
      excludeCredentialIds: [],
      sessionId: owner === null ? null : other.id,
      now,
    });

    const response = await verifyAdd({
      cookie: signedIn.cookie,
      authenticator: createTestAuthenticator(),
      options,
    });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('challenge-expired');
    expect(await storedNicknames()).toEqual(['iPhone']);
    expect(await auditLog()).toEqual([]);
    expect(await alertedEvents()).toEqual([]);
  });

  it('rejects a passkey that is already registered', async () => {
    const { authenticator } = await registerPasskey('iPhone');
    const signedIn = await signIn({ steppedUp: true });

    const response = await verifyAdd({
      cookie: signedIn.cookie,
      authenticator,
      options: await requestOptions(signedIn.cookie),
    });

    expect(response.statusCode).toBe(409);
    expect(errorCodeOf(response)).toBe('passkey-already-registered');
    expect(await storedNicknames()).toEqual(['iPhone']);
    expect(await auditLog()).toEqual([]);
    expect(await alertedEvents()).toEqual([]);
  });
});

describe('PATCH /api/auth/passkeys/:id', () => {
  it('renames a passkey without a step-up', async () => {
    const { row } = await registerPasskey('iPhone');
    const signedIn = await signIn();

    const response = await send('PATCH', `/api/auth/passkeys/${row.id}`, {
      cookie: signedIn.cookie,
      payload: { nickname: '  Work phone ' },
    });

    expect(response.statusCode).toBe(200);
    expect(passkeySchema.parse(response.json())).toMatchObject({
      id: row.id,
      nickname: 'Work phone',
    });
    expect(await storedNicknames()).toEqual(['Work phone']);
  });

  it('answers 404 for an unknown id', async () => {
    await registerPasskey('iPhone');
    const signedIn = await signIn();

    const response = await send('PATCH', `/api/auth/passkeys/${randomUUID()}`, {
      cookie: signedIn.cookie,
      payload: { nickname: 'Ghost' },
    });

    expect(response.statusCode).toBe(404);
    expect(errorCodeOf(response)).toBe('passkey-not-found');
  });

  it.each([
    ['a malformed id', 'not-a-uuid', { nickname: 'Phone' }],
    ['an empty nickname', undefined, { nickname: '   ' }],
  ])('rejects %s', async (_name, id, payload) => {
    const { row } = await registerPasskey('iPhone');
    const signedIn = await signIn();

    const response = await send('PATCH', `/api/auth/passkeys/${id ?? row.id}`, {
      cookie: signedIn.cookie,
      payload,
    });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await storedNicknames()).toEqual(['iPhone']);
  });
});

describe('DELETE /api/auth/passkeys/:id', () => {
  it('needs a step-up', async () => {
    await registerPasskey('iPhone');
    const { row } = await registerPasskey('Laptop');
    const signedIn = await signIn();

    const response = await send('DELETE', `/api/auth/passkeys/${row.id}`, {
      cookie: signedIn.cookie,
    });

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('step-up-required');
    expect(await storedNicknames()).toEqual(['iPhone', 'Laptop']);
  });

  it('deletes a passkey within the step-up window', async () => {
    await registerPasskey('iPhone');
    const { row } = await registerPasskey('Laptop');
    const signedIn = await signIn({ steppedUp: true });

    const response = await send('DELETE', `/api/auth/passkeys/${row.id}`, {
      cookie: signedIn.cookie,
    });

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(await storedNicknames()).toEqual(['iPhone']);
    expect(await auditLog()).toEqual([{ kind: 'passkey_removed', detail: 'Laptop' }]);
  });

  it('refuses to delete the last passkey', async () => {
    const { row } = await registerPasskey('iPhone');
    const signedIn = await signIn({ steppedUp: true });

    const response = await send('DELETE', `/api/auth/passkeys/${row.id}`, {
      cookie: signedIn.cookie,
    });

    expect(response.statusCode).toBe(409);
    expect(errorCodeOf(response)).toBe('last-passkey');
    expect(await storedNicknames()).toEqual(['iPhone']);
    expect(await auditLog()).toEqual([]);
  });

  it('answers 404 for an unknown id', async () => {
    await registerPasskey('iPhone');
    await registerPasskey('Laptop');
    const signedIn = await signIn({ steppedUp: true });

    const response = await send('DELETE', `/api/auth/passkeys/${randomUUID()}`, {
      cookie: signedIn.cookie,
    });

    expect(response.statusCode).toBe(404);
    expect(errorCodeOf(response)).toBe('passkey-not-found');
    expect(await storedNicknames()).toEqual(['iPhone', 'Laptop']);
  });
});
