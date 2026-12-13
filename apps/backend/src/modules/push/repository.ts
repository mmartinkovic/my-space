import { and, asc, eq, gte, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { pushSubscription } from '../../db/schema/index.ts';

export type PushSubscriptionRow = typeof pushSubscription.$inferSelect;

/** A subscription as the browser reported it, keys already normalised by the request schema. */
export type PushSubscriptionInput = {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly label: string;
  /** `null` = the request had no `User-Agent` header. */
  readonly userAgent: string | null;
};

/** Like the security audit log, user agents are kept to their first 300 characters. */
const userAgentMaxLength = 300;

/** Failed deliveries in a row after which a subscription is deleted (DATA-MODEL.md). */
const maxConsecutiveFailures = 10;

/** Web Push subscriptions (`push_subscription`), one per browser install. */
export type PushSubscriptionRepository = {
  /**
   * Stores a subscription. A known endpoint keeps its id and creation time; its keys, label and
   * user agent are replaced and its failure count is reset, because the browser re-subscribed.
   */
  readonly upsert: (input: PushSubscriptionInput) => Promise<PushSubscriptionRow>;
  /** Every subscription, oldest first. */
  readonly list: () => Promise<readonly PushSubscriptionRow[]>;
  /** Sets the label; `undefined` when no subscription has this id. */
  readonly rename: (input: {
    readonly id: string;
    readonly label: string;
  }) => Promise<PushSubscriptionRow | undefined>;
  /** Deletes a subscription; `false` when no subscription has this id. */
  readonly remove: (id: string) => Promise<boolean>;
  /** Notes a delivery: the failure count starts over. */
  readonly recordSuccess: (input: { readonly id: string; readonly at: Date }) => Promise<void>;
  /** Counts a failed delivery; the 10th in a row deletes the subscription. `true` = deleted. */
  readonly recordFailure: (id: string) => Promise<boolean>;
};

export const createPushSubscriptionRepository = (db: Database): PushSubscriptionRepository => ({
  upsert: async ({ endpoint, p256dh, auth, label, userAgent }) => {
    const values = {
      p256dh,
      auth,
      label,
      userAgent: userAgent?.slice(0, userAgentMaxLength) ?? null,
    };
    const [row] = await db
      .insert(pushSubscription)
      .values({ endpoint, ...values })
      .onConflictDoUpdate({
        target: pushSubscription.endpoint,
        set: { ...values, consecutiveFailures: 0 },
      })
      .returning();
    if (row === undefined) {
      throw new Error('push_subscription upsert returned no row');
    }
    return row;
  },

  list: () =>
    db
      .select()
      .from(pushSubscription)
      .orderBy(asc(pushSubscription.createdAt), asc(pushSubscription.id)),

  rename: async ({ id, label }) => {
    const [row] = await db
      .update(pushSubscription)
      .set({ label })
      .where(eq(pushSubscription.id, id))
      .returning();
    return row;
  },

  remove: async (id) => {
    const deleted = await db
      .delete(pushSubscription)
      .where(eq(pushSubscription.id, id))
      .returning({ id: pushSubscription.id });
    return deleted.length > 0;
  },

  recordSuccess: async ({ id, at }) => {
    await db
      .update(pushSubscription)
      .set({ lastSuccessAt: at, consecutiveFailures: 0 })
      .where(eq(pushSubscription.id, id));
  },

  recordFailure: async (id) => {
    await db
      .update(pushSubscription)
      .set({ consecutiveFailures: sql`${pushSubscription.consecutiveFailures} + 1` })
      .where(eq(pushSubscription.id, id));
    // The DELETE checks the count again, so a device that re-subscribed (or received another
    // push) in the meantime keeps its subscription.
    const deleted = await db
      .delete(pushSubscription)
      .where(
        and(
          eq(pushSubscription.id, id),
          gte(pushSubscription.consecutiveFailures, maxConsecutiveFailures),
        ),
      )
      .returning({ id: pushSubscription.id });
    return deleted.length > 0;
  },
});
