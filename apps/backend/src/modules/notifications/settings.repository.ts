import {
  channels,
  notificationTypes,
  type NotificationPreference,
  type NotificationSettings,
} from '@projectu/core-schemas';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { appSettings, notification, notificationPreference } from '../../db/schema/index.ts';

/** Changed parts only; a part or a pair left out keeps its value. */
export type NotificationSettingsChanges = {
  readonly quietHours?: NotificationSettings['quietHours'];
  /** Every pair at most once. */
  readonly preferences?: readonly NotificationPreference[];
};

/** The channel matrix (`notification_preference`) and the quiet hours (`app_settings`). */
export type NotificationSettingsRepository = {
  readonly read: () => Promise<NotificationSettings>;
  /**
   * Applies all changes in one transaction and returns the settings after it. Changed quiet hours
   * also put the notifications deferred by the old ones back to their original time, so the next
   * dispatcher run decides again.
   */
  readonly update: (input: {
    readonly changes: NotificationSettingsChanges;
    readonly now: Date;
  }) => Promise<NotificationSettings>;
};

/** A PostgreSQL `time` reads as `HH:mm:ss`; the API has minutes. */
const toMinutePrecision = (time: string): string => time.slice(0, 'HH:mm'.length);

/** `lock` keeps other updates of the settings waiting until the transaction ends. */
const readQuietHours = async (
  db: Database | Transaction,
  { lock }: { readonly lock: boolean },
): Promise<NotificationSettings['quietHours']> => {
  const query = db
    .select({ start: appSettings.quietHoursStart, end: appSettings.quietHoursEnd })
    .from(appSettings);
  const [stored] = await (lock ? query.for('update') : query);
  if (stored === undefined) {
    throw new Error('app_settings has no row');
  }
  return { start: toMinutePrecision(stored.start), end: toMinutePrecision(stored.end) };
};

/** Every type × channel pair; one without a row is disabled. */
const readPreferences = async (db: Database | Transaction): Promise<NotificationPreference[]> => {
  const stored = await db.select().from(notificationPreference);
  return notificationTypes.flatMap((type) =>
    channels.map((channel) => ({
      type,
      channel,
      enabled: stored.some((row) => row.type === type && row.channel === channel && row.enabled),
    })),
  );
};

const undoDeferrals = async (transaction: Transaction, now: Date): Promise<void> => {
  await transaction
    .update(notification)
    .set({ scheduledFor: sql`${notification.deferredFrom}`, updatedAt: now })
    .where(and(eq(notification.status, 'pending'), isNotNull(notification.deferredFrom)));
};

export const createNotificationSettingsRepository = (
  db: Database,
): NotificationSettingsRepository => ({
  read: async () => ({
    quietHours: await readQuietHours(db, { lock: false }),
    preferences: await readPreferences(db),
  }),

  update: ({ changes: { quietHours, preferences }, now }) =>
    db.transaction(async (transaction) => {
      // Concurrent updates run one after another, so each returns what it has just stored. The
      // dispatcher locks the row too, so no deferral by the old quiet hours is missed below.
      const storedQuietHours = await readQuietHours(transaction, { lock: true });
      if (quietHours !== undefined) {
        await transaction.update(appSettings).set({
          quietHoursStart: quietHours.start,
          quietHoursEnd: quietHours.end,
          updatedAt: now,
        });
        if (
          quietHours.start !== storedQuietHours.start ||
          quietHours.end !== storedQuietHours.end
        ) {
          await undoDeferrals(transaction, now);
        }
      }
      if (preferences !== undefined) {
        await transaction
          .insert(notificationPreference)
          .values([...preferences])
          .onConflictDoUpdate({
            target: [notificationPreference.type, notificationPreference.channel],
            set: { enabled: sql`excluded.enabled` },
          });
      }
      return {
        quietHours: quietHours ?? storedQuietHours,
        preferences: await readPreferences(transaction),
      };
    }),
});
