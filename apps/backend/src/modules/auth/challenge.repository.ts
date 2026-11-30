import { randomBytes } from 'node:crypto';
import { and, eq, lte } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { webauthnChallenge } from '../../db/schema/index.ts';

export type ChallengeKind = (typeof webauthnChallenge.$inferSelect)['kind'];

/** How long a WebAuthn ceremony may take (SECURITY.md §3). */
export const challengeLifetimeMs = 5 * 60_000;

const challengeBytes = 32;

export type ConsumedChallenge = {
  /** Session the ceremony belongs to (step-up, recovery registration); `null` for setup and login. */
  readonly sessionId: string | null;
};

/**
 * Server-side WebAuthn challenges: single-use, valid for `challengeLifetimeMs`. Callers pass
 * `now`, so the TTL is testable without a real clock.
 */
export type ChallengeRepository = {
  /** Stores a fresh random challenge and returns its bytes. Expired challenges are purged first. */
  readonly issue: (input: {
    readonly kind: ChallengeKind;
    readonly sessionId: string | null;
    readonly now: Date;
  }) => Promise<Buffer>;
  /**
   * Deletes the challenge on this verification attempt, whatever its outcome. `undefined` when it
   * is unknown, already consumed or expired — the client has to restart the ceremony.
   */
  readonly consume: (input: {
    readonly kind: ChallengeKind;
    readonly challenge: Buffer;
    readonly now: Date;
  }) => Promise<ConsumedChallenge | undefined>;
};

export const createChallengeRepository = (db: Database): ChallengeRepository => ({
  issue: async ({ kind, sessionId, now }) => {
    // Keeps the table at a handful of rows without a cleanup job.
    await db.delete(webauthnChallenge).where(lte(webauthnChallenge.expiresAt, now));
    const challenge = randomBytes(challengeBytes);
    await db.insert(webauthnChallenge).values({
      kind,
      challenge,
      sessionId,
      createdAt: now,
      expiresAt: new Date(now.getTime() + challengeLifetimeMs),
    });
    return challenge;
  },

  consume: async ({ kind, challenge, now }) => {
    // One DELETE … RETURNING: of two concurrent attempts with the same challenge, only one gets the row.
    const [deleted] = await db
      .delete(webauthnChallenge)
      .where(and(eq(webauthnChallenge.kind, kind), eq(webauthnChallenge.challenge, challenge)))
      .returning({
        sessionId: webauthnChallenge.sessionId,
        expiresAt: webauthnChallenge.expiresAt,
      });
    if (deleted === undefined || deleted.expiresAt.getTime() <= now.getTime()) {
      return undefined;
    }
    return { sessionId: deleted.sessionId };
  },
});
