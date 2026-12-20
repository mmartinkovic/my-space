import { and, asc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import type { Channel, NotificationType } from '@projectu/core-schemas';
import type { Database, Transaction } from '../../db/client.ts';
import {
  appSettings,
  notification,
  notificationDelivery,
  notificationPreference,
} from '../../db/schema/index.ts';
import type { NotificationRow } from './repository.ts';

/** The owner's settings a dispatch tick needs. */
export type DispatchSettings = Pick<
  typeof appSettings.$inferSelect,
  'locale' | 'timezone' | 'quietHoursStart' | 'quietHoursEnd'
>;

/** What became of one channel's delivery attempt. */
export type DeliveryResult =
  | {
      readonly status: 'sent';
      /** Telegram `message_id`; `null` for Web Push. */
      readonly providerMessageId: string | null;
    }
  | {
      readonly status: 'failed';
      /** Stored and shown on the System page: no secrets, no response bodies. */
      readonly error: string;
    };

export type DispatchRepository = {
  /**
   * Reads the settings and keeps them from changing until the transaction ends. Without the lock,
   * quiet hours changed meanwhile would miss a notification this tick defers by the old ones.
   */
  readonly lockSettings: () => Promise<DispatchSettings>;
  /** Channels switched on per type (`notification_preference`); a missing row means disabled. */
  readonly enabledChannels: () => Promise<ReadonlyMap<NotificationType, readonly Channel[]>>;
  /**
   * Locks notifications that are due at `now`, oldest first, together with those that have been
   * `sending` since `interruptedBefore` or longer: their dispatcher died. Rows another
   * transaction has locked are skipped. The locks last until the transaction ends.
   */
  readonly lockDue: (input: {
    readonly now: Date;
    readonly interruptedBefore: Date;
    readonly limit: number;
  }) => Promise<readonly NotificationRow[]>;
  /** Clears `deferredFrom` unless it is given: only a deferral has one. */
  readonly update: (input: {
    readonly id: string;
    readonly values: Partial<
      Pick<
        NotificationRow,
        'status' | 'scheduledFor' | 'deferredFrom' | 'attempts' | 'lastError' | 'sentAt'
      >
    >;
    readonly now: Date;
  }) => Promise<void>;
  /** Gives claimed notifications back unsent, as if this attempt had not been started. */
  readonly release: (input: {
    readonly ids: readonly string[];
    readonly now: Date;
  }) => Promise<void>;
  /**
   * Records that a channel is about to be sent. `false` = this channel has already delivered the
   * notification and must not be used again. Until `finishDelivery` the row reads as a failed
   * attempt, which is what it is when the process dies here.
   */
  readonly startDelivery: (input: {
    readonly notificationId: string;
    readonly channel: Channel;
    readonly now: Date;
  }) => Promise<boolean>;
  readonly finishDelivery: (input: {
    readonly notificationId: string;
    readonly channel: Channel;
    readonly result: DeliveryResult;
  }) => Promise<void>;
};

const unfinishedDeliveryError = 'Interrupted before the result was recorded';

/** Persistence of the dispatcher (ARCHITECTURE.md §5); the planners have their own repository. */
export const createDispatchRepository = (db: Database | Transaction): DispatchRepository => ({
  lockSettings: async () => {
    const [settings] = await db
      .select({
        locale: appSettings.locale,
        timezone: appSettings.timezone,
        quietHoursStart: appSettings.quietHoursStart,
        quietHoursEnd: appSettings.quietHoursEnd,
      })
      .from(appSettings)
      .for('share');
    if (settings === undefined) {
      throw new Error('app_settings has no row');
    }
    return settings;
  },

  enabledChannels: async () => {
    const enabled = await db
      .select({ type: notificationPreference.type, channel: notificationPreference.channel })
      .from(notificationPreference)
      .where(eq(notificationPreference.enabled, true))
      .orderBy(asc(notificationPreference.type), asc(notificationPreference.channel));
    const channelsByType = new Map<NotificationType, Channel[]>();
    for (const { type, channel } of enabled) {
      channelsByType.set(type, [...(channelsByType.get(type) ?? []), channel]);
    }
    return channelsByType;
  },

  lockDue: ({ now, interruptedBefore, limit }) =>
    db
      .select()
      .from(notification)
      .where(
        or(
          and(eq(notification.status, 'pending'), lte(notification.scheduledFor, now)),
          and(eq(notification.status, 'sending'), lte(notification.updatedAt, interruptedBefore)),
        ),
      )
      .orderBy(asc(notification.scheduledFor), asc(notification.id))
      .limit(limit)
      .for('update', { skipLocked: true }),

  update: async ({ id, values, now }) => {
    await db
      .update(notification)
      .set({ deferredFrom: null, ...values, updatedAt: now })
      .where(eq(notification.id, id));
  },

  release: async ({ ids, now }) => {
    await db
      .update(notification)
      .set({ status: 'pending', attempts: sql`${notification.attempts} - 1`, updatedAt: now })
      .where(and(inArray(notification.id, [...ids]), eq(notification.status, 'sending')));
  },

  startDelivery: async ({ notificationId, channel, now }) => {
    const attempt = {
      status: 'failed',
      error: unfinishedDeliveryError,
      attemptedAt: now,
    } as const;
    const started = await db
      .insert(notificationDelivery)
      .values({ notificationId, channel, ...attempt })
      .onConflictDoUpdate({
        target: [notificationDelivery.notificationId, notificationDelivery.channel],
        set: attempt,
        setWhere: eq(notificationDelivery.status, 'failed'),
      })
      .returning({ id: notificationDelivery.id });
    return started.length > 0;
  },

  finishDelivery: async ({ notificationId, channel, result }) => {
    await db
      .update(notificationDelivery)
      .set(
        result.status === 'sent'
          ? { status: 'sent', providerMessageId: result.providerMessageId, error: null }
          : { status: 'failed', error: result.error },
      )
      .where(
        and(
          eq(notificationDelivery.notificationId, notificationId),
          eq(notificationDelivery.channel, channel),
        ),
      );
  },
});
