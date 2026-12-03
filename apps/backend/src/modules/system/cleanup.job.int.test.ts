import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { session, webauthnChallenge } from '../../db/schema/index.ts';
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

const runCleanup = async () => {
  const entries: object[] = [];
  const record = (fields: object) => entries.push(fields);
  const job = createCleanupJob({
    db,
    clock: () => now,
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
});

describe('system.cleanup', () => {
  beforeEach(async () => {
    await db.delete(webauthnChallenge);
    await db.delete(session);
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
    });
    expect(entries).toEqual([{ deletedChallenges: 2, deletedSessions: 2 }]);
  });

  it('can run again with nothing left to delete', async () => {
    const activeSession = await insertSession(fromNow(1));

    await runCleanup();
    const entries = await runCleanup();

    expect(await remainingIds()).toEqual({ sessions: [activeSession], challenges: [] });
    expect(entries).toEqual([{ deletedChallenges: 0, deletedSessions: 0 }]);
  });
});
