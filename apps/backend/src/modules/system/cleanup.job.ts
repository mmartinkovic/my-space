import { lt, lte } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { authEvent, session, telegramUpdate, webauthnChallenge } from '../../db/schema/index.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import type { JobDefinition } from '../../jobs/registry.ts';

export type CleanupJobOptions = {
  readonly db: Database;
  readonly clock: () => Date;
  readonly log: JobLogger;
};

/** Telegram redelivers an update for at most 24 hours (DATA-SOURCES.md §6). */
const telegramUpdateRetentionMs = 7 * 24 * 60 * 60 * 1000;

/** One calendar year, so a leap day does not shorten the retention of the audit log. */
const oneYearBefore = (now: Date): Date => {
  const date = new Date(now);
  date.setUTCFullYear(date.getUTCFullYear() - 1);
  return date;
};

/**
 * Deletes rows nothing can use any more (expired sessions and challenges, Telegram updates that can
 * no longer be redelivered) and audit log entries past their one-year retention.
 * Expired sessions and challenges are already refused when read, so deleting them only keeps the
 * tables small. Safe to repeat: a retry finds nothing left to delete.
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
    const authEvents = await db
      .delete(authEvent)
      .where(lt(authEvent.createdAt, oneYearBefore(now)));
    const telegramUpdates = await db
      .delete(telegramUpdate)
      .where(lt(telegramUpdate.receivedAt, new Date(now.getTime() - telegramUpdateRetentionMs)));
    log.info(
      {
        deletedChallenges: challenges.rowCount,
        deletedSessions: sessions.rowCount,
        deletedAuthEvents: authEvents.rowCount,
        deletedTelegramUpdates: telegramUpdates.rowCount,
      },
      'expired rows deleted',
    );
  },
});
