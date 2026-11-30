import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { authEvent, session } from '../../db/schema/index.ts';
import { sessionCookieName } from '../../plugins/auth.ts';
import { createAuthEventWriter } from './auth-event.ts';
import { createChallengeRepository } from './challenge.repository.ts';
import { createCredentialRepository } from './credential.repository.ts';
import { createSessionRepository } from './session.repository.ts';
import { createSessionService } from './session.service.ts';
import { createWebAuthnService } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

const now = new Date('2026-03-01T12:00:00Z');
const clock = () => now;
const sessions = createSessionService({ repository: createSessionRepository(db), clock });

const createApp = () =>
  buildTestApp({
    sessions,
    login: {
      webauthn: createWebAuthnService({
        appOrigin: testAppOrigin,
        rpId: new URL(testAppOrigin).hostname,
        rpName: 'Dashboard',
        challenges: createChallengeRepository(db),
        credentials: createCredentialRepository(db),
      }),
      authEvents: createAuthEventWriter(db),
      clock,
    },
  });

let app = createApp();

beforeEach(async () => {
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

const signIn = async () => {
  const { token } = await sessions.create({
    scope: 'full',
    clientKind: 'web',
    userAgent: 'vitest',
    ip: '127.0.0.1',
  });
  return token;
};

const post = (url: string, token?: string) =>
  app.inject({
    method: 'POST',
    url,
    headers: {
      origin: testAppOrigin,
      ...(token === undefined ? {} : { cookie: `${sessionCookieName}=${token}` }),
    },
  });

const expectCookieCleared = (response: LightMyRequestResponse) => {
  expect(response.cookies.find((entry) => entry.name === sessionCookieName)).toMatchObject({
    value: '',
    maxAge: 0,
    path: '/',
    httpOnly: true,
    secure: true,
  });
};

describe('POST /api/auth/logout', () => {
  it('deletes only the current session and clears the cookie', async () => {
    const current = await signIn();
    const other = await signIn();

    const response = await post('/api/auth/logout', current);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expectCookieCleared(response);
    expect(await sessions.authenticate(current)).toBeUndefined();
    expect(await sessions.authenticate(other)).toBeDefined();
    expect(await db.select().from(authEvent)).toEqual([
      expect.objectContaining({ kind: 'session_revoked', detail: 'logout' }),
    ]);
    expect((await post('/api/auth/logout', current)).statusCode).toBe(401);
  });

  it('requires a session', async () => {
    expect((await post('/api/auth/logout')).statusCode).toBe(401);
    expect((await post('/api/auth/logout/everywhere')).statusCode).toBe(401);
  });
});

describe('POST /api/auth/logout/everywhere', () => {
  it('deletes every session', async () => {
    const current = await signIn();
    await signIn();
    await signIn();

    const response = await post('/api/auth/logout/everywhere', current);

    expect(response.statusCode).toBe(204);
    expectCookieCleared(response);
    expect(await db.select().from(session)).toEqual([]);
    expect(await db.select().from(authEvent)).toEqual([
      expect.objectContaining({ kind: 'session_revoked', detail: 'logout everywhere: 3 sessions' }),
    ]);
  });
});
