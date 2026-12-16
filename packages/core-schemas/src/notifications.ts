import { z } from 'zod';
import { authEventKindSchema } from './auth.ts';
import { idSchema } from './common.ts';
import { dataSourceSchema } from './system.ts';

/** What a notification is about (DATA-MODEL.md `notification_type`, features/notifications.md). */
export const notificationTypes = [
  'morning_brief',
  'deadline_reminder',
  'football_kickoff',
  'football_result',
  'f1_session_start',
  'f1_result',
  'budget_limit',
  'system',
] as const;

export const notificationTypeSchema = z.enum(notificationTypes);

/** Lifecycle of a planned notification (ARCHITECTURE.md §5). */
export const notificationStatuses = [
  'pending',
  'sending',
  'sent',
  'failed',
  'cancelled',
  'expired',
] as const;

export const notificationStatusSchema = z.enum(notificationStatuses);

/** Delivery channels (ADR 0006). */
export const channels = ['web_push', 'telegram'] as const;

export const channelSchema = z.enum(channels);

/** Outcome of one channel's delivery attempt. */
export const deliveryStatuses = ['sent', 'failed'] as const;

export const deliveryStatusSchema = z.enum(deliveryStatuses);

/** Lead time of a sports reminder (`event_reminder_rule.minutes_before`, checked in the database too). */
export const reminderMinutesBeforeSchema = z.int().min(5).max(1440);

/** Percentages of a monthly category limit that trigger a `budget_limit` notification. */
export const budgetThresholdPercents = [80, 100] as const;

/** A calendar month, `YYYY-MM`. */
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: 'Invalid month' });

const leadTimeParamsSchema = z.strictObject({ minutesBefore: reminderMinutesBeforeSchema });

const noParamsSchema = z.strictObject({});

/** Why a `system` notification was raised (features/notifications.md "Default routing"). */
const systemParamsSchema = z.discriminatedUnion('reason', [
  z.strictObject({ reason: z.literal('source_failing'), source: dataSourceSchema }),
  z.strictObject({ reason: z.literal('backup_failed') }),
  z.strictObject({ reason: z.literal('security_event'), authEvent: authEventKindSchema }),
]);

/**
 * `notification.type` together with its `params` column: the small typed payload the renderer
 * needs at send time, besides the row the notification references. Parse `{ type, params }` of a
 * row with this schema on every read and write (DATA-MODEL.md `notification`).
 */
export const notificationParamsSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('morning_brief'),
    params: z.strictObject({ localDate: z.iso.date() }),
  }),
  z.object({
    type: z.literal('deadline_reminder'),
    params: z.strictObject({ offsetDays: z.int().min(1).max(30) }),
  }),
  z.object({ type: z.literal('football_kickoff'), params: leadTimeParamsSchema }),
  z.object({ type: z.literal('football_result'), params: noParamsSchema }),
  z.object({ type: z.literal('f1_session_start'), params: leadTimeParamsSchema }),
  z.object({ type: z.literal('f1_result'), params: noParamsSchema }),
  z.object({
    type: z.literal('budget_limit'),
    params: z.strictObject({
      thresholdPercent: z.literal(budgetThresholdPercents),
      month: monthSchema,
    }),
  }),
  z.object({ type: z.literal('system'), params: systemParamsSchema }),
]);

export const notificationIdSchema = idSchema('NotificationId');

/** The latest attempt to deliver a notification on one channel. */
export const notificationDeliverySchema = z.object({
  channel: channelSchema,
  status: deliveryStatusSchema,
  /** `null` = delivered. Free of secrets and response content by contract of the writer. */
  error: z.string().nullable(),
  attemptedAt: z.iso.datetime(),
});

/**
 * A notification as the System page lists it. It says neither which event or deadline it is about
 * nor what its text is, so it cannot reveal a result hidden by the spoiler mode.
 */
export const notificationListItemSchema = z.object({
  id: notificationIdSchema,
  type: notificationTypeSchema,
  status: notificationStatusSchema,
  scheduledFor: z.iso.datetime(),
  /** `null` = never expires. */
  expiresAt: z.iso.datetime().nullable(),
  /** `null` unless `status` is `sent`. */
  sentAt: z.iso.datetime().nullable(),
  /** Why the last failed attempt failed, also when a later one succeeded; `null` = none failed. */
  lastError: z.string().nullable(),
  /** In the order of `channels`; a channel that was not tried is missing. */
  deliveries: z.array(notificationDeliverySchema),
});

/** `GET /api/notifications`; both lists hold at most a fixed number of notifications. */
export const notificationListResponseSchema = z.object({
  /** Waiting or being sent, soonest first. */
  upcoming: z.array(notificationListItemSchema),
  /** Sent, failed, expired or cancelled, latest change first. */
  recent: z.array(notificationListItemSchema),
});

export type NotificationType = z.infer<typeof notificationTypeSchema>;
export type NotificationStatus = z.infer<typeof notificationStatusSchema>;
export type Channel = z.infer<typeof channelSchema>;
export type DeliveryStatus = z.infer<typeof deliveryStatusSchema>;
export type NotificationParams = z.infer<typeof notificationParamsSchema>;
export type NotificationId = z.infer<typeof notificationIdSchema>;
export type NotificationDelivery = z.infer<typeof notificationDeliverySchema>;
export type NotificationListItem = z.infer<typeof notificationListItemSchema>;
export type NotificationListResponse = z.infer<typeof notificationListResponseSchema>;
