import { randomUUID } from 'node:crypto';
import { localDateOf } from '@projectu/core-domain';
import { notificationParamsSchema } from '@projectu/core-schemas';
import type { Database } from '../../db/client.ts';
import { appSettings } from '../../db/schema/index.ts';
import type { SourceOutageNotifier } from '../../integrations/http/source-status.ts';
import type { SecurityAlertSender } from '../auth/security-alert.ts';
import { createNotificationRepository } from './repository.ts';

/** News about an outage is of no use a day later; a source that still fails gets a new alert. */
const outageLifetimeMs = 24 * 60 * 60 * 1000;

const readTimezone = async (db: Database): Promise<string> => {
  const [settings] = await db.select({ timezone: appSettings.timezone }).from(appSettings);
  if (settings === undefined) {
    throw new Error('app_settings has no row');
  }
  return settings.timezone;
};

/**
 * Stores at most one `system` notification per source and local day. It only inserts a missing
 * one: further failures must not move a notification that waits for a retry or for the end of
 * quiet hours. That also ends the loop in which an alert about Telegram fails to be delivered
 * through Telegram.
 */
export const createSourceOutageNotifier =
  (db: Database): SourceOutageNotifier =>
  async ({ source, at }) => {
    const localDate = localDateOf({ instant: at, zone: await readTimezone(db) });
    const { type, params } = notificationParamsSchema.parse({
      type: 'system',
      params: { reason: 'source_failing', source },
    });
    await createNotificationRepository(db).insertIfMissing({
      notification: {
        type,
        params,
        dedupeKey: `system:${source}:${localDate}`,
        scheduledFor: at,
        expiresAt: new Date(at.getTime() + outageLifetimeMs),
        sportEventId: null,
      },
      now: at,
    });
  };

/**
 * Stores one `system` notification per security event, due at once. It never expires: the owner
 * has to learn about the event however late the message gets through. Quiet hours do not defer it
 * (`isQuietHoursExempt`).
 */
export const createSecurityAlertSender =
  (db: Database): SecurityAlertSender =>
  async ({ kind, at }) => {
    const { type, params } = notificationParamsSchema.parse({
      type: 'system',
      params: { reason: 'security_event', authEvent: kind },
    });
    await createNotificationRepository(db).insertPending({
      notification: {
        type,
        params,
        dedupeKey: `system:security:${randomUUID()}`,
        scheduledFor: at,
        expiresAt: null,
        sportEventId: null,
      },
      now: at,
    });
  };
