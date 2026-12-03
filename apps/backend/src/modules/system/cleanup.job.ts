import { lte } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { session, webauthnChallenge } from '../../db/schema/index.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import type { JobDefinition } from '../../jobs/registry.ts';

export type CleanupJobOptions = {
  readonly db: Database;
  readonly clock: () => Date;
  readonly log: JobLogger;
};

/**
 * Deletes rows nothing can use any more. Expired sessions and challenges are already refused when
 * read, so this only keeps the tables small. Safe to repeat: a retry finds nothing left to delete.
 */
export const createCleanupJob = ({ db, clock, log }: CleanupJobOptions): JobDefinition => ({
  name: 'system.cleanup',
  cronUtc: '0 3 * * *',
  handler: async () => {
    const now = clock();
    // Challenges first: deleting a session cascades to its challenges, which would hide them from the count.
    const challenges = await db
      .delete(webauthnChallenge)
      .where(lte(webauthnChallenge.expiresAt, now));
    const sessions = await db.delete(session).where(lte(session.expiresAt, now));
    log.info(
      { deletedChallenges: challenges.rowCount, deletedSessions: sessions.rowCount },
      'expired rows deleted',
    );
  },
});
