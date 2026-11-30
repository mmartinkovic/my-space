import {
  authenticationOptionsSchema,
  errorResponseSchema,
  stepUpResponseSchema,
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
import { session, webauthnChallenge, webauthnCredential } from '../../db/schema/index.ts';
import { sessionCookieName, sessionOf } from '../../plugins/auth.ts';
import { createAuthEventWriter } from './auth-event.ts';
import { createChallengeRepository } from './challenge.repository.ts';
import { createCredentialRepository } from './credential.repository.ts';
import { createSessionRepository } from './session.repository.ts';
import { createSessionService, stepUpLifetimeMs, type SessionScope } from './session.service.ts';
import { assertSteppedUp } from './step-up.ts';
import { createWebAuthnService, generateUserHandle } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

const start = new Date('2026-03-01T12:00:00Z');
let now = start;
const clock = () => now;

const webauthn = createWebAuthnService({
  appOrigin: testAppOrigin,
  rpId: new URL(testAppOrigin).hostname,
  rpName: 'Dashboard',
  challenges: createChallengeRepository(db),
  credentials: createCredentialRepository(db),
});
const sessions = createSessionService({ repository: createSessionRepository(db), clock });

const sensitivePath = '/api/test/sensitive';

/** The production app plus a probe route behind the step-up guard. */
const createApp = () => {
  const app = buildTestApp({
    sessions,
    login: { webauthn, authEvents: createAuthEventWriter(db), clock },
  });
  app.post(sensitivePath, (request) => {
    assertSteppedUp({ session: sessionOf(request), now: clock() });
    return { ok: true };
  });
  return app;
};

let app = createApp();

beforeEach(async () => {
  await db.delete(webauthnCredential);
  await db.delete(webauthnChallenge);
  await db.delete(session);
  now = start;
  app = createApp();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

const registerPasskey = async (): Promise<TestAuthenticator> => {
  const authenticator = createTestAuthenticator();
  const options = await webauthn.registrationOptions({
    userHandle: generateUserHandle(),
    excludeCredentialIds: [],
    sessionId: null,
    now,
  });
  const { credential } = await webauthn.verifyRegistration({
    response: authenticator.register({ options, origin: testAppOrigin }),
    nickname: 'iPhone',
    now,
  });
  await db.insert(webauthnCredential).values(credential);
  return authenticator;
};

const signIn = async (scope: SessionScope = 'full') => {
  const issued = await sessions.create({
    scope,
    clientKind: 'web',
    userAgent: 'vitest',
    ip: '127.0.0.1',
  });
  return { id: issued.session.id, cookie: `${sessionCookieName}=${issued.token}` };
};

const post = (
  url: string,
  { cookie, payload }: { readonly cookie: string; readonly payload?: Record<string, unknown> },
) =>
  app.inject({
    method: 'POST',
    url,
    headers: { origin: testAppOrigin, cookie },
    ...(payload === undefined ? {} : { payload }),
  });

const requestOptions = async (cookie: string) => {
  const response = await post('/api/auth/step-up/options', { cookie });
  expect(response.statusCode).toBe(200);
  return authenticationOptionsSchema.parse(response.json());
};

const verifyStepUp = ({
  cookie,
  authenticator,
  options,
}: {
  readonly cookie: string;
  readonly authenticator: TestAuthenticator;
  readonly options: Parameters<TestAuthenticator['authenticate']>[0]['options'];
}) =>
  post('/api/auth/step-up/verify', {
    cookie,
    payload: { response: authenticator.authenticate({ options, origin: testAppOrigin }) },
  });

const elevatedUntilOf = async (sessionId: string) => {
  const [row] = await db
    .select({ elevatedUntil: session.elevatedUntil })
    .from(session)
    .where(eq(session.id, sessionId));
  return row?.elevatedUntil;
};

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

describe('POST /api/auth/step-up/*', () => {
  it('binds the authentication challenge to the signed-in session', async () => {
    const signedIn = await signIn();

    const { challenge, ...rest } = await requestOptions(signedIn.cookie);

    expect(rest).toEqual({
      rpId: new URL(testAppOrigin).hostname,
      timeout: 5 * 60_000,
      userVerification: 'required',
    });
    const rows = await db.select().from(webauthnChallenge);
    expect(rows).toEqual([
      expect.objectContaining({ kind: 'authentication', sessionId: signedIn.id }),
    ]);
    expect(rows[0]?.challenge.toString('base64url')).toBe(challenge);
  });

  it('opens a 10-minute step-up window for this session only', async () => {
    const authenticator = await registerPasskey();
    const signedIn = await signIn();
    const other = await signIn();

    const response = await verifyStepUp({
      cookie: signedIn.cookie,
      authenticator,
      options: await requestOptions(signedIn.cookie),
    });

    expect(response.statusCode).toBe(200);
    const elevatedUntil = new Date(start.getTime() + stepUpLifetimeMs);
    expect(stepUpResponseSchema.parse(response.json())).toEqual({
      elevatedUntil: elevatedUntil.toISOString(),
    });
    expect(await elevatedUntilOf(signedIn.id)).toEqual(elevatedUntil);
    expect(await elevatedUntilOf(other.id)).toBeNull();
  });

  it('guards sensitive actions: 403 before the step-up, allowed within 10 minutes, 403 after', async () => {
    const authenticator = await registerPasskey();
    const signedIn = await signIn();
    const other = await signIn();

    const before = await post(sensitivePath, { cookie: signedIn.cookie });
    expect(before.statusCode).toBe(403);
    expect(errorCodeOf(before)).toBe('step-up-required');

    const stepUp = await verifyStepUp({
      cookie: signedIn.cookie,
      authenticator,
      options: await requestOptions(signedIn.cookie),
    });
    expect(stepUp.statusCode).toBe(200);

    expect((await post(sensitivePath, { cookie: signedIn.cookie })).statusCode).toBe(200);
    expect((await post(sensitivePath, { cookie: other.cookie })).statusCode).toBe(403);

    now = new Date(start.getTime() + stepUpLifetimeMs - 1);
    expect((await post(sensitivePath, { cookie: signedIn.cookie })).statusCode).toBe(200);

    now = new Date(start.getTime() + stepUpLifetimeMs);
    const after = await post(sensitivePath, { cookie: signedIn.cookie });
    expect(after.statusCode).toBe(403);
    expect(errorCodeOf(after)).toBe('step-up-required');
  });

  it('rejects a login challenge', async () => {
    const authenticator = await registerPasskey();
    const signedIn = await signIn();
    const options = await webauthn.authenticationOptions({ sessionId: null, now });

    const response = await verifyStepUp({ cookie: signedIn.cookie, authenticator, options });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('challenge-expired');
    expect(await elevatedUntilOf(signedIn.id)).toBeNull();
  });

  it("rejects another session's challenge", async () => {
    const authenticator = await registerPasskey();
    const signedIn = await signIn();
    const other = await signIn();
    const options = await requestOptions(other.cookie);

    const response = await verifyStepUp({ cookie: signedIn.cookie, authenticator, options });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('challenge-expired');
    expect(await elevatedUntilOf(signedIn.id)).toBeNull();
    expect(await elevatedUntilOf(other.id)).toBeNull();
  });

  it('rejects a passkey that is not registered', async () => {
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
    const signedIn = await signIn();

    const response = await verifyStepUp({
      cookie: signedIn.cookie,
      authenticator: stranger,
      options: await requestOptions(signedIn.cookie),
    });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('unknown-passkey');
    expect(await elevatedUntilOf(signedIn.id)).toBeNull();
  });

  it('refuses a recovery session', async () => {
    const recovery = await signIn('recovery');

    const response = await post('/api/auth/step-up/options', { cookie: recovery.cookie });

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('recovery-session');
    expect(await db.select().from(webauthnChallenge)).toEqual([]);
  });
});
