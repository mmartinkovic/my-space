import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, instant, primaryId } from './columns.ts';
import {
  channelEnum,
  deliveryStatusEnum,
  f1SessionTypeEnum,
  notificationStatusEnum,
  notificationTypeEnum,
  sportEnum,
} from './enums.ts';
import { deadline } from './school.ts';
import { sportEvent } from './sports.ts';

/**
 * Which channels each notification type goes to (features/notifications.md "Default routing").
 * Seeded with the defaults for every type × channel pair; a missing row means disabled.
 */
export const notificationPreference = pgTable(
  'notification_preference',
  {
    type: notificationTypeEnum().notNull(),
    channel: channelEnum().notNull(),
    enabled: boolean().notNull(),
  },
  (table) => [
    primaryKey({ name: 'notification_preference_pkey', columns: [table.type, table.channel] }),
  ],
);

/**
 * Lead times of sports reminders: football has one rule set for every match, F1 one per session
 * type. Seeded with the defaults (DATA-MODEL.md `event_reminder_rule`).
 */
export const eventReminderRule = pgTable(
  'event_reminder_rule',
  {
    id: primaryId(),
    sport: sportEnum().notNull(),
    /** NULL for football; required for F1. */
    f1SessionType: f1SessionTypeEnum(),
    minutesBefore: smallint().notNull(),
  },
  (table) => [
    unique('event_reminder_rule_unique')
      .on(table.sport, table.f1SessionType, table.minutesBefore)
      .nullsNotDistinct(),
    check(
      'event_reminder_rule_session_type_check',
      sql`(${table.sport} = 'f1') = (${table.f1SessionType} IS NOT NULL)`,
    ),
    check('event_reminder_rule_minutes_check', sql`${table.minutesBefore} BETWEEN 5 AND 1440`),
  ],
);

/**
 * One planned notification, created idempotently by a planner and sent by the dispatcher
 * (ARCHITECTURE.md §5). At most one reference column is set; the reference to `budget_category` is
 * added by the migration that creates that table.
 */
export const notification = pgTable(
  'notification',
  {
    id: primaryId(),
    type: notificationTypeEnum().notNull(),
    dedupeKey: text().notNull().unique('notification_dedupe_key_unique'),
    status: notificationStatusEnum().notNull().default('pending'),
    scheduledFor: instant().notNull(),
    /**
     * When it was due before quiet hours moved it; NULL = not deferred. New quiet hours put a
     * deferred notification back to this time, so the dispatcher decides again.
     */
    deferredFrom: instant(),
    /** NULL = never expires. */
    expiresAt: instant(),
    /** The sport event of a kickoff/session reminder or result; required for those types. */
    sportEventId: uuid().references(() => sportEvent.id, { onDelete: 'cascade' }),
    /** The deadline of a reminder; required for `deadline_reminder`. */
    deadlineId: uuid().references(() => deadline.id, { onDelete: 'cascade' }),
    /** Typed per `type` by `notificationParamsSchema` (core-schemas); parse on read and write. */
    params: jsonb().notNull(),
    attempts: smallint().notNull().default(0),
    /** NULL = no failed attempt. */
    lastError: text(),
    createdAt: createdAt(),
    updatedAt: instant().notNull().defaultNow(),
    /** Set exactly when `status` is `sent`. */
    sentAt: instant(),
  },
  (table) => [
    check(
      'notification_expires_at_check',
      sql`${table.expiresAt} IS NULL OR ${table.expiresAt} > ${table.createdAt}`,
    ),
    check('notification_params_check', sql`jsonb_typeof(${table.params}) = 'object'`),
    check('notification_attempts_check', sql`${table.attempts} BETWEEN 0 AND 10`),
    check(
      'notification_sent_at_check',
      sql`(${table.status} = 'sent') = (${table.sentAt} IS NOT NULL)`,
    ),
    index('notification_pending_scheduled_for_idx')
      .on(table.scheduledFor)
      .where(sql`${table.status} = 'pending'`),
    check(
      'notification_reference_check',
      sql`num_nonnulls(${table.sportEventId}, ${table.deadlineId}) <= 1`,
    ),
    check(
      'notification_sport_event_check',
      sql`${table.type} NOT IN ('football_kickoff', 'football_result', 'f1_session_start', 'f1_result') OR ${table.sportEventId} IS NOT NULL`,
    ),
    check(
      'notification_deadline_check',
      sql`${table.type} <> 'deadline_reminder' OR ${table.deadlineId} IS NOT NULL`,
    ),
    index('notification_created_at_idx').on(table.createdAt.desc()),
    index('notification_sport_event_id_idx').on(table.sportEventId),
    index('notification_deadline_id_idx').on(table.deadlineId),
  ],
);

/**
 * One channel's delivery of a notification. Inserted before sending; the unique pair keeps a
 * channel from being sent twice (ARCHITECTURE.md §5) and also indexes `notification_id`.
 */
export const notificationDelivery = pgTable(
  'notification_delivery',
  {
    id: primaryId(),
    notificationId: uuid()
      .notNull()
      .references(() => notification.id, { onDelete: 'cascade' }),
    channel: channelEnum().notNull(),
    status: deliveryStatusEnum().notNull(),
    /** Telegram `message_id`, used to edit the message later; NULL for Web Push. */
    providerMessageId: text(),
    /** Why the attempt failed; set exactly when `status` is `failed`. */
    error: text(),
    attemptedAt: instant().notNull().defaultNow(),
  },
  (table) => [
    unique('notification_delivery_channel_unique').on(table.notificationId, table.channel),
    check(
      'notification_delivery_error_check',
      sql`(${table.status} = 'failed') = (${table.error} IS NOT NULL)`,
    ),
  ],
);
