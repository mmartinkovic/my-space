import { createHash } from 'node:crypto';
import { and, eq, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { notification } from '../../db/schema/index.ts';

export type NotificationRow = typeof notification.$inferSelect;

/** The planned part of a notification: what a planner decides, the rest is the dispatcher's. */
export type PlannedNotificationValues = Pick<
  NotificationRow,
  'type' | 'dedupeKey' | 'scheduledFor' | 'expiresAt' | 'sportEventId' | 'params'
>;

/**
 * Persistence of `notification` for the planners. Create it on a transaction: the scope lock and
 * the row locks hold until that transaction ends. Only `insertIfMissing` needs none.
 */
export type NotificationRepository = {
  /**
   * Serialises planners of the same scope until the transaction ends, so two runs cannot both
   * insert the same new dedupe key.
   */
  readonly lockScope: (scope: string) => Promise<void>;
  /** Every notification whose dedupe key lies in the scope, locked for update. */
  readonly findInScope: (scope: string) => Promise<readonly NotificationRow[]>;
  /** Inserts a new pending notification, created at `now`. */
  readonly insertPending: (input: {
    readonly notification: PlannedNotificationValues;
    readonly now: Date;
  }) => Promise<void>;
  /**
   * Inserts a new pending notification unless its dedupe key exists, in whatever status. Safe
   * without the scope lock.
   */
  readonly insertIfMissing: (input: {
    readonly notification: PlannedNotificationValues;
    readonly now: Date;
  }) => Promise<void>;
  /** Replaces the planned values of a notification that is still pending. */
  readonly reschedule: (input: {
    readonly id: string;
    readonly notification: PlannedNotificationValues;
    readonly now: Date;
  }) => Promise<void>;
  /**
   * Makes a cancelled notification pending again with new planned values and a clean retry
   * history, because it is wanted again.
   */
  readonly revive: (input: {
    readonly id: string;
    readonly notification: PlannedNotificationValues;
    readonly now: Date;
  }) => Promise<void>;
  /** Cancels a notification that is still pending. */
  readonly cancelPending: (input: { readonly id: string; readonly now: Date }) => Promise<void>;
};

/**
 * A key lies in a scope when it equals the scope or continues it after a `:`, so the scope
 * `deadline:1` covers `deadline:1:7` but not `deadline:12:7`.
 */
const inScope = (scope: string) =>
  or(
    eq(notification.dedupeKey, scope),
    sql`starts_with(${notification.dedupeKey}, ${`${scope}:`})`,
  );

/** 64-bit advisory lock key of a scope; a hash collision only serialises two unrelated scopes. */
const scopeLockKey = (scope: string): string =>
  createHash('sha256').update(scope, 'utf8').digest().readBigInt64BE(0).toString();

export const createNotificationRepository = (
  db: Database | Transaction,
): NotificationRepository => ({
  lockScope: async (scope) => {
    await db.execute(sql`SELECT pg_advisory_xact_lock(${scopeLockKey(scope)}::bigint)`);
  },

  findInScope: (scope) => db.select().from(notification).where(inScope(scope)).for('update'),

  insertPending: async ({ notification: values, now }) => {
    await db.insert(notification).values({ ...values, createdAt: now, updatedAt: now });
  },

  insertIfMissing: async ({ notification: values, now }) => {
    await db
      .insert(notification)
      .values({ ...values, createdAt: now, updatedAt: now })
      .onConflictDoNothing({ target: notification.dedupeKey });
  },

  reschedule: async ({ id, notification: values, now }) => {
    await db
      .update(notification)
      .set({ ...values, deferredFrom: null, updatedAt: now })
      .where(and(eq(notification.id, id), eq(notification.status, 'pending')));
  },

  revive: async ({ id, notification: values, now }) => {
    await db
      .update(notification)
      .set({
        ...values,
        status: 'pending',
        deferredFrom: null,
        attempts: 0,
        lastError: null,
        updatedAt: now,
      })
      .where(and(eq(notification.id, id), eq(notification.status, 'cancelled')));
  },

  cancelPending: async ({ id, now }) => {
    await db
      .update(notification)
      .set({ status: 'cancelled', deferredFrom: null, updatedAt: now })
      .where(and(eq(notification.id, id), eq(notification.status, 'pending')));
  },
});
