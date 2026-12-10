import { sql } from 'drizzle-orm';
import { check, pgTable, smallint, text } from 'drizzle-orm/pg-core';
import { createdAt, instant, primaryId } from './columns.ts';

/**
 * Web Push subscriptions, one per browser install (ADR 0006). Keys are stored as the browser
 * reports them, in unpadded base64url: `p256dh` is a 65-byte P-256 point (87 characters), `auth`
 * a 16-byte secret (22 characters). A subscription is deleted on 404/410 from the push service or
 * after 10 consecutive failures.
 */
export const pushSubscription = pgTable(
  'push_subscription',
  {
    id: primaryId(),
    endpoint: text().notNull().unique('push_subscription_endpoint_unique'),
    p256dh: text().notNull(),
    auth: text().notNull(),
    /** NULL = the browser sent no `User-Agent` header. */
    userAgent: text(),
    label: text().notNull(),
    createdAt: createdAt(),
    /** NULL = no push delivered yet. */
    lastSuccessAt: instant(),
    consecutiveFailures: smallint().notNull().default(0),
  },
  (table) => [
    check('push_subscription_endpoint_check', sql`${table.endpoint} LIKE 'https://%'`),
    check('push_subscription_p256dh_check', sql`${table.p256dh} ~ '^[A-Za-z0-9_-]{87}$'`),
    check('push_subscription_auth_check', sql`${table.auth} ~ '^[A-Za-z0-9_-]{22}$'`),
    check('push_subscription_label_check', sql`char_length(${table.label}) BETWEEN 1 AND 64`),
    check('push_subscription_failures_check', sql`${table.consecutiveFailures} >= 0`),
  ],
);
