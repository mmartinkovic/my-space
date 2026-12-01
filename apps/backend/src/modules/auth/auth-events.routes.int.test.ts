import { authEventListResponseSchema, errorResponseSchema } from '@projectu/core-schemas';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { authEvent, session } from '../../db/schema/index.ts';
import { sessionCookieName } from '../../plugins/auth.ts';
import { createAuthEventReader } from './auth-event.ts';
import { authEventListLimit } from './auth-events.routes.ts';
import { createSessionRepository } from './session.repository.ts';
import { createSessionService, type SessionScope } from './session.service.ts';

const database = await createTestDatabase();
const { db } = database;

const start = new Date('2026-03-01T12:00:00Z');
const at = (offsetMinutes: number) => new Date(start.getTime() + offsetMinutes * 60_000);

const sessions = createSessionService({
  repository: createSessionRepository(db),
  clock: () => start,
});

const createApp = () =>
  buildTestApp({ sessions, securityLog: { authEvents: createAuthEventReader(db) } });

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

const sessionCookie = async (scope: SessionScope = 'full') => {
  const issued = await sessions.create({
    scope,
    clientKind: 'web',
    userAgent: 'vitest',
    ip: '127.0.0.1',
  });
  return `${sessionCookieName}=${issued.token}`;
};

const listEvents = (cookie?: string) =>
  app.inject({
    method: 'GET',
    url: '/api/auth/events',
    headers: cookie === undefined ? {} : { cookie },
  });

describe('GET /api/auth/events', () => {
  it('lists the events newest first and shows only passkey nicknames as details', async () => {
    const [cli, failed, added, revoked] = await db
      .insert(authEvent)
      .values([
        { kind: 'auth_reset', detail: 'removed 1 passkeys', createdAt: at(-40) },
        {
          kind: 'login_failed',
          ip: '192.0.2.7',
          userAgent: 'curl',
          detail: 'invalid-recovery-code',
          createdAt: at(-30),
        },
        {
          kind: 'passkey_added',
          ip: '192.0.2.1',
          userAgent: 'Safari on iPhone',
          detail: 'iPhone',
          createdAt: at(-20),
        },
        {
          kind: 'session_revoked',
          ip: '192.0.2.1',
          userAgent: 'Safari on iPhone',
          detail: 'revoked session 0192f3a4-5b6c-7d8e-9f01-23456789abcd',
          createdAt: at(-10),
        },
      ])
      .returning({ id: authEvent.id });

    const response = await listEvents(await sessionCookie());

    expect(response.statusCode).toBe(200);
    expect(authEventListResponseSchema.parse(response.json())).toEqual({
      events: [
        {
          id: revoked?.id,
          kind: 'session_revoked',
          createdAt: at(-10).toISOString(),
          ip: '192.0.2.1',
          userAgent: 'Safari on iPhone',
          passkeyNickname: null,
        },
        {
          id: added?.id,
          kind: 'passkey_added',
          createdAt: at(-20).toISOString(),
          ip: '192.0.2.1',
          userAgent: 'Safari on iPhone',
          passkeyNickname: 'iPhone',
        },
        {
          id: failed?.id,
          kind: 'login_failed',
          createdAt: at(-30).toISOString(),
          ip: '192.0.2.7',
          userAgent: 'curl',
          passkeyNickname: null,
        },
        {
          id: cli?.id,
          kind: 'auth_reset',
          createdAt: at(-40).toISOString(),
          ip: null,
          userAgent: null,
          passkeyNickname: null,
        },
      ],
    });
  });

  it(`returns only the ${String(authEventListLimit)} newest events`, async () => {
    const total = authEventListLimit + 5;
    await db.insert(authEvent).values(
      Array.from({ length: total }, (_, index) => ({
        kind: 'login_succeeded' as const,
        detail: `passkey ${String(index)}`,
        createdAt: at(index),
      })),
    );

    const response = await listEvents(await sessionCookie());

    const { events } = authEventListResponseSchema.parse(response.json());
    expect(events).toHaveLength(authEventListLimit);
    expect(events[0]?.passkeyNickname).toBe(`passkey ${String(total - 1)}`);
    expect(events.at(-1)?.passkeyNickname).toBe(`passkey ${String(total - authEventListLimit)}`);
  });

  it('answers an empty list when nothing was logged', async () => {
    const response = await listEvents(await sessionCookie());

    expect(authEventListResponseSchema.parse(response.json())).toEqual({ events: [] });
  });

  it('requires a full session', async () => {
    expect((await listEvents()).statusCode).toBe(401);

    const refused = await listEvents(await sessionCookie('recovery'));
    expect(refused.statusCode).toBe(403);
    expect(errorResponseSchema.parse(refused.json()).error.code).toBe('recovery-session');
  });
});
