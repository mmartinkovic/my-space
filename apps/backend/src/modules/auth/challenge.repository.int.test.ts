import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { session, webauthnChallenge } from '../../db/schema/index.ts';
import { challengeLifetimeMs, createChallengeRepository } from './challenge.repository.ts';

const database = await createTestDatabase();
const { db } = database;
const repository = createChallengeRepository(db);

afterAll(async () => {
  await database.drop();
});

const issuedAt = new Date('2026-03-01T12:00:00Z');
const later = (ms: number) => new Date(issuedAt.getTime() + ms);

const insertSession = async () => {
  const [row] = await db
    .insert(session)
    .values({
      tokenHash: randomBytes(32),
      scope: 'full',
      createdAt: issuedAt,
      expiresAt: later(60 * 60_000),
      userAgent: 'test',
      ip: '192.0.2.1',
    })
    .returning();
  if (row === undefined) {
    throw new Error('session insert returned no row');
  }
  return row;
};

describe('challenge repository', () => {
  it('issues 32 random bytes that expire after five minutes', async () => {
    const challenge = await repository.issue({
      kind: 'registration',
      sessionId: null,
      now: issuedAt,
    });

    const [row] = await db
      .select()
      .from(webauthnChallenge)
      .where(eq(webauthnChallenge.challenge, challenge));
    expect(challenge).toHaveLength(32);
    expect(row?.kind).toBe('registration');
    expect(row?.expiresAt).toEqual(later(challengeLifetimeMs));
  });

  it('consumes a challenge once: reuse is rejected', async () => {
    const challenge = await repository.issue({
      kind: 'registration',
      sessionId: null,
      now: issuedAt,
    });

    const first = await repository.consume({ kind: 'registration', challenge, now: later(1000) });
    const second = await repository.consume({ kind: 'registration', challenge, now: later(2000) });

    expect(first).toEqual({ sessionId: null });
    expect(second).toBeUndefined();
  });

  it('rejects an expired challenge and deletes it anyway', async () => {
    const challenge = await repository.issue({
      kind: 'authentication',
      sessionId: null,
      now: issuedAt,
    });

    const result = await repository.consume({
      kind: 'authentication',
      challenge,
      now: later(challengeLifetimeMs),
    });

    expect(result).toBeUndefined();
    expect(
      await db.select().from(webauthnChallenge).where(eq(webauthnChallenge.challenge, challenge)),
    ).toEqual([]);
  });

  it('accepts a challenge until just before it expires', async () => {
    const challenge = await repository.issue({
      kind: 'authentication',
      sessionId: null,
      now: issuedAt,
    });

    const result = await repository.consume({
      kind: 'authentication',
      challenge,
      now: later(challengeLifetimeMs - 1),
    });

    expect(result).toEqual({ sessionId: null });
  });

  it('does not match a challenge issued for the other ceremony kind', async () => {
    const challenge = await repository.issue({
      kind: 'registration',
      sessionId: null,
      now: issuedAt,
    });

    expect(
      await repository.consume({ kind: 'authentication', challenge, now: later(1000) }),
    ).toBeUndefined();
    expect(await repository.consume({ kind: 'registration', challenge, now: later(1000) })).toEqual(
      {
        sessionId: null,
      },
    );
  });

  it('rejects an unknown challenge', async () => {
    expect(
      await repository.consume({
        kind: 'registration',
        challenge: randomBytes(32),
        now: issuedAt,
      }),
    ).toBeUndefined();
  });

  it('returns the session a challenge was issued for', async () => {
    const { id } = await insertSession();
    const challenge = await repository.issue({
      kind: 'authentication',
      sessionId: id,
      now: issuedAt,
    });

    expect(
      await repository.consume({ kind: 'authentication', challenge, now: later(1000) }),
    ).toEqual({ sessionId: id });
  });

  it('purges expired challenges when issuing a new one', async () => {
    const stale = await repository.issue({ kind: 'registration', sessionId: null, now: issuedAt });

    await repository.issue({
      kind: 'registration',
      sessionId: null,
      now: later(challengeLifetimeMs),
    });

    expect(
      await db.select().from(webauthnChallenge).where(eq(webauthnChallenge.challenge, stale)),
    ).toEqual([]);
  });

  it('lets only one of two concurrent attempts consume the challenge', async () => {
    const challenge = await repository.issue({
      kind: 'registration',
      sessionId: null,
      now: issuedAt,
    });

    const results = await Promise.all([
      repository.consume({ kind: 'registration', challenge, now: later(1000) }),
      repository.consume({ kind: 'registration', challenge, now: later(1000) }),
    ]);

    expect(results.filter((result) => result !== undefined)).toHaveLength(1);
  });
});
