import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { authEvent, session, telegramUpdate, webauthnChallenge } from '../../db/schema/index.ts';
import { createCleanupJob } from './cleanup.job.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

const now = new Date('2026-03-01T03:00:00Z');
const fromNow = (ms: number) => new Date(now.getTime() + ms);
const createdAt = fromNow(-60 * 60_000);

const insertSession = async (expiresAt: Date): Promise<string> => {
  const [row] = await db
    .insert(session)
    .values({
      tokenHash: randomBytes(32),
      scope: 'full',
      createdAt,
      expiresAt,
      userAgent: 'test',
      ip: '192.0.2.1',
    })
    .returning({ id: session.id });
  if (row === undefined) {
    throw new Error('session insert returned no row');
  }
  return row.id;
};

const insertChallenge = async ({
  expiresAt,
  sessionId = null,
}: {
  readonly expiresAt: Date;
  readonly sessionId?: string | null;
}): Promise<string> => {
  const [row] = await db
    .insert(webauthnChallenge)
    .values({
      kind: 'authentication',
      challenge: randomBytes(32),
      sessionId,
      createdAt,
      expiresAt,
    })
    .returning({ id: webauthnChallenge.id });
  if (row === undefined) {
    throw new Error('challenge insert returned no row');
  }
  return row.id;
};

const insertAuthEvent = async (eventCreatedAt: Date): Promise<string> => {
  const [row] = await db
    .insert(authEvent)
    .values({ kind: 'login_succeeded', createdAt: eventCreatedAt })
    .returning({ id: authEvent.id });
  if (row === undefined) {
    throw new Error('auth event insert returned no row');
  }
  return row.id;
};

const runCleanup = async (at = now) => {
  const entries: object[] = [];
  const record = (fields: object) => entries.push(fields);
  const job = createCleanupJob({
    db,
    clock: () => at,
    log: { info: record, warn: record, error: record },
  });
  await job.handler({ jobId: 'test', data: null, signal: new AbortController().signal });
  return entries;
};

const remainingIds = async () => ({
  sessions: (await db.select({ id: session.id }).from(session)).map(({ id }) => id),
  challenges: (await db.select({ id: webauthnChallenge.id }).from(webauthnChallenge)).map(
    ({ id }) => id,
  ),
  authEvents: (await db.select({ id: authEvent.id }).from(authEvent)).map(({ id }) => id),
});

describe('system.cleanup', () => {
  beforeEach(async () => {
    await db.delete(webauthnChallenge);
    await db.delete(session);
    await db.delete(authEvent);
    await db.delete(telegramUpdate);
  });

  it('deletes only expired sessions and challenges', async () => {
    await insertSession(fromNow(-1));
    await insertSession(now);
    const activeSession = await insertSession(fromNow(1));
    await insertChallenge({ expiresAt: fromNow(-1), sessionId: activeSession });
    await insertChallenge({ expiresAt: now });
    const activeChallenge = await insertChallenge({ expiresAt: fromNow(1) });

    const entries = await runCleanup();

    expect(await remainingIds()).toEqual({
      sessions: [activeSession],
      challenges: [activeChallenge],
      authEvents: [],
    });
    expect(entries).toEqual([
      { deletedChallenges: 2, deletedSessions: 2, deletedAuthEvents: 0, deletedTelegramUpdates: 0 },
    ]);
  });

  it('deletes only audit log entries older than one year', async () => {
    await insertAuthEvent(new Date('2025-03-01T02:59:59.999Z'));
    const exactlyOneYearOld = await insertAuthEvent(new Date('2025-03-01T03:00:00Z'));
    const recent = await insertAuthEvent(fromNow(-1));

    const entries = await runCleanup();

    const { authEvents } = await remainingIds();
    expect(new Set(authEvents)).toEqual(new Set([exactlyOneYearOld, recent]));
    expect(entries).toEqual([
      { deletedChallenges: 0, deletedSessions: 0, deletedAuthEvents: 1, deletedTelegramUpdates: 0 },
    ]);
  });

  it('keeps audit log entries for the whole year when it contains a leap day', async () => {
    const exactlyOneYearOld = await insertAuthEvent(new Date('2027-03-01T03:00:00Z'));

    await runCleanup(new Date('2028-03-01T03:00:00Z'));

    expect((await remainingIds()).authEvents).toEqual([exactlyOneYearOld]);
  });

  it('deletes only Telegram updates received more than 7 days ago', async () => {
    await db.insert(telegramUpdate).values([
      { updateId: 1, receivedAt: new Date('2026-02-22T02:59:59.999Z') },
      { updateId: 2, receivedAt: new Date('2026-02-22T03:00:00Z') },
      { updateId: 3, receivedAt: fromNow(-1) },
    ]);

    const entries = await runCleanup();

    const remaining = await db.select({ updateId: telegramUpdate.updateId }).from(telegramUpdate);
    expect(new Set(remaining.map(({ updateId }) => updateId))).toEqual(new Set([2, 3]));
    expect(entries).toEqual([
      {
        deletedChallenges: 0,
        deletedSessions: 0,
        deletedAuthEvents: 0,
        deletedTelegramUpdates: 1,
      },
    ]);
  });

  it('can run again with nothing left to delete', async () => {
    const activeSession = await insertSession(fromNow(1));

    await runCleanup();
    const entries = await runCleanup();

    expect(await remainingIds()).toEqual({
      sessions: [activeSession],
      challenges: [],
      authEvents: [],
    });
    expect(entries).toEqual([
      { deletedChallenges: 0, deletedSessions: 0, deletedAuthEvents: 0, deletedTelegramUpdates: 0 },
    ]);
  });
});
