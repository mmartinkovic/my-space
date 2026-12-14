import { asc, desc, inArray, notInArray } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { notification, notificationDelivery } from '../../db/schema/index.ts';

/** Statuses of a notification that is still to be sent; every other one is final. */
const upcomingStatuses = ['pending', 'sending'] as const;

/** What the list shows; the event, the deadline, the params and the dedupe key stay here. */
const listedColumns = {
  id: notification.id,
  type: notification.type,
  status: notification.status,
  scheduledFor: notification.scheduledFor,
  expiresAt: notification.expiresAt,
  sentAt: notification.sentAt,
  lastError: notification.lastError,
};

type ListedNotificationRow = Pick<typeof notification.$inferSelect, keyof typeof listedColumns>;

export type ListedDelivery = Pick<
  typeof notificationDelivery.$inferSelect,
  'channel' | 'status' | 'error' | 'attemptedAt'
>;

export type ListedNotification = ListedNotificationRow & {
  readonly deliveries: readonly ListedDelivery[];
};

export type NotificationLists = {
  /** Waiting or being sent, soonest first. */
  readonly upcoming: readonly ListedNotification[];
  /** Sent, failed, expired or cancelled, latest change first. */
  readonly recent: readonly ListedNotification[];
};

/** Reads both lists, each with at most `limit` notifications. */
export type NotificationListReader = (input: {
  readonly limit: number;
}) => Promise<NotificationLists>;

const readDeliveries = async (
  db: Transaction,
  notificationIds: readonly string[],
): Promise<ReadonlyMap<string, readonly ListedDelivery[]>> => {
  const rows = await db
    .select({
      notificationId: notificationDelivery.notificationId,
      channel: notificationDelivery.channel,
      status: notificationDelivery.status,
      error: notificationDelivery.error,
      attemptedAt: notificationDelivery.attemptedAt,
    })
    .from(notificationDelivery)
    .where(inArray(notificationDelivery.notificationId, [...notificationIds]))
    .orderBy(asc(notificationDelivery.channel));
  const byNotification = new Map<string, ListedDelivery[]>();
  for (const { notificationId, ...delivery } of rows) {
    byNotification.set(notificationId, [...(byNotification.get(notificationId) ?? []), delivery]);
  }
  return byNotification;
};

/**
 * The notifications of the System page. One snapshot serves all three queries, so a notification
 * the dispatcher finishes meanwhile is neither in both lists nor in none.
 */
export const createNotificationListReader =
  (db: Database): NotificationListReader =>
  ({ limit }) =>
    db.transaction(
      async (transaction) => {
        const upcoming = await transaction
          .select(listedColumns)
          .from(notification)
          .where(inArray(notification.status, [...upcomingStatuses]))
          .orderBy(asc(notification.scheduledFor), asc(notification.id))
          .limit(limit);
        // No index serves this order; sorting the few thousand rows a year brings is cheap.
        const recent = await transaction
          .select(listedColumns)
          .from(notification)
          .where(notInArray(notification.status, [...upcomingStatuses]))
          .orderBy(desc(notification.updatedAt), desc(notification.id))
          .limit(limit);
        const deliveries = await readDeliveries(
          transaction,
          [...upcoming, ...recent].map(({ id }) => id),
        );
        const withDeliveries = (row: ListedNotificationRow): ListedNotification => ({
          ...row,
          deliveries: deliveries.get(row.id) ?? [],
        });
        return { upcoming: upcoming.map(withDeliveries), recent: recent.map(withDeliveries) };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
