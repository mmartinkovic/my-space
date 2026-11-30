import { randomUUID } from 'node:crypto';
import { errorResponseSchema, sessionListResponseSchema } from '@projectu/core-schemas';
import type { HTTPMethods, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { authEvent, session } from '../../db/schema/index.ts';
import { sessionCookieName } from '../../plugins/auth.ts';
import { createAuthEventWriter } from './auth-event.ts';
import { createChallengeRepository } from './challenge.repository.ts';
import { createCredentialRepository } from './credential.repository.ts';
import { createSessionRepository } from './session.repository.ts';
import {
  createSessionService,
  fullSessionLifetimeMs,
  stepUpLifetimeMs,
  type SessionScope,
} from './session.service.ts';
import { createWebAuthnService } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

const start = new Date('2026-03-01T12:00:00Z');
let now = start;
const clock = () => now;
const at = (offsetMs: number) => new Date(start.getTime() + offsetMs);
const minuteMs = 60_000;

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
  now = start;
  app = createApp();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

/** Creates a session at the current `now`. */
const signIn = async ({
  scope = 'full',
  steppedUp = false,
  userAgent = 'vitest',
}: {
  readonly scope?: SessionScope;
  readonly steppedUp?: boolean;
  readonly userAgent?: string;
} = {}) => {
  const issued = await sessions.create({ scope, clientKind: 'web', userAgent, ip: '127.0.0.1' });
  if (steppedUp) {
    await sessions.elevate(issued.session.id);
  }
  return {
    id: issued.session.id,
    token: issued.token,
    cookie: `${sessionCookieName}=${issued.token}`,
  };
};

const send = (method: HTTPMethods, url: string, cookie?: string) =>
  app.inject({
    method,
    url,
    headers: { origin: testAppOrigin, ...(cookie === undefined ? {} : { cookie }) },
  });

const revoke = (id: string, cookie: string) => send('DELETE', `/api/auth/sessions/${id}`, cookie);

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

const sessionCookieOf = (response: LightMyRequestResponse) =>
  response.cookies.find((entry) => entry.name === sessionCookieName);

const auditLog = () =>
  db.select({ kind: authEvent.kind, detail: authEvent.detail }).from(authEvent);

describe('GET /api/auth/sessions', () => {
  it('lists the active sessions most recently seen first and marks the current one', async () => {
    now = at(-fullSessionLifetimeMs - minuteMs);
    await signIn({ userAgent: 'expired' });
    now = at(-2 * 60 * minuteMs);
    const laptop = await signIn({ userAgent: 'Firefox on Windows' });
    now = at(-5 * minuteMs);
    const recovery = await signIn({ scope: 'recovery', userAgent: 'Safari on iPhone' });
    now = start;
    const current = await signIn({ userAgent: 'Safari on Mac' });

    const response = await send('GET', '/api/auth/sessions', current.cookie);

    expect(response.statusCode).toBe(200);
    expect(sessionListResponseSchema.parse(response.json())).toEqual({
      sessions: [
        {
          id: current.id,
          scope: 'full',
          clientKind: 'web',
          createdAt: start.toISOString(),
          lastSeenAt: start.toISOString(),
          expiresAt: at(fullSessionLifetimeMs).toISOString(),
          userAgent: 'Safari on Mac',
          ip: '127.0.0.1',
          current: true,
        },
        expect.objectContaining({
          id: recovery.id,
          scope: 'recovery',
          userAgent: 'Safari on iPhone',
          current: false,
        }),
        expect.objectContaining({
          id: laptop.id,
          scope: 'full',
          lastSeenAt: at(-2 * 60 * minuteMs).toISOString(),
          userAgent: 'Firefox on Windows',
          current: false,
        }),
      ],
    });
  });

  it('requires a full session', async () => {
    const recovery = await signIn({ scope: 'recovery' });

    expect((await send('GET', '/api/auth/sessions')).statusCode).toBe(401);
    const refused = await send('GET', '/api/auth/sessions', recovery.cookie);
    expect(refused.statusCode).toBe(403);
    expect(errorCodeOf(refused)).toBe('recovery-session');
  });
});

describe('DELETE /api/auth/sessions/:id', () => {
  it('refuses to revoke another session without step-up', async () => {
    const other = await signIn();
    const current = await signIn();

    const response = await revoke(other.id, current.cookie);

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('step-up-required');
    expect(await sessions.authenticate(other.token)).toBeDefined();
    expect(await auditLog()).toEqual([]);
  });

  it('revokes another session within the step-up window', async () => {
    const other = await signIn();
    const current = await signIn({ steppedUp: true });
    now = at(stepUpLifetimeMs - 1);

    const response = await revoke(other.id, current.cookie);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(await sessions.authenticate(other.token)).toBeUndefined();
    expect(await sessions.authenticate(current.token)).toBeDefined();
    expect(await auditLog()).toEqual([
      { kind: 'session_revoked', detail: `revoked session ${other.id}` },
    ]);
  });

  it('refuses to revoke another session once the step-up window has closed', async () => {
    const other = await signIn();
    const current = await signIn({ steppedUp: true });
    now = at(stepUpLifetimeMs);

    const response = await revoke(other.id, current.cookie);

    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response)).toBe('step-up-required');
    expect(await sessions.authenticate(other.token)).toBeDefined();
  });

  it('revokes the current session like logout, without step-up', async () => {
    const other = await signIn();
    const current = await signIn();

    const response = await revoke(current.id, current.cookie);

    expect(response.statusCode).toBe(204);
    expect(sessionCookieOf(response)).toMatchObject({
      value: '',
      maxAge: 0,
      path: '/',
      httpOnly: true,
      secure: true,
    });
    expect(await sessions.authenticate(current.token)).toBeUndefined();
    expect(await sessions.authenticate(other.token)).toBeDefined();
    expect(await auditLog()).toEqual([{ kind: 'session_revoked', detail: 'logout' }]);
    expect((await send('GET', '/api/auth/sessions', current.cookie)).statusCode).toBe(401);
  });

  it('answers 404 for an unknown session and 400 for a malformed id', async () => {
    const current = await signIn({ steppedUp: true });

    const unknown = await revoke(randomUUID(), current.cookie);
    expect(unknown.statusCode).toBe(404);
    expect(errorCodeOf(unknown)).toBe('session-not-found');

    const malformed = await revoke('not-a-uuid', current.cookie);
    expect(malformed.statusCode).toBe(400);
    expect(errorCodeOf(malformed)).toBe('validation');
    expect(await auditLog()).toEqual([]);
  });

  it('requires a session', async () => {
    expect((await send('DELETE', `/api/auth/sessions/${randomUUID()}`)).statusCode).toBe(401);
  });
});
