import { randomUUID } from 'node:crypto';
import { localDateOf, type SystemNotificationParams } from '@projectu/core-domain';
import { notificationParamsSchema } from '@projectu/core-schemas';
import type { Database, Transaction } from '../../db/client.ts';
import { appSettings } from '../../db/schema/index.ts';
import type { SourceOutageNotifier } from '../../integrations/http/source-status.ts';
import type { SecurityAlertSender } from '../auth/security-alert.ts';
import { createNotificationRepository } from './repository.ts';

/** News about a failure is of no use a day later; one that lasts gets a new alert. */
const dailyAlertLifetimeMs = 24 * 60 * 60 * 1000;

const readTimezone = async (db: Database | Transaction): Promise<string> => {
  const [settings] = await db.select({ timezone: appSettings.timezone }).from(appSettings);
  if (settings === undefined) {
    throw new Error('app_settings has no row');
  }
  return settings.timezone;
};

/**
 * Stores at most one `system` notification per subject and local day. It only inserts a missing
 * one: further failures must not move a notification that waits for a retry or for the end of
 * quiet hours.
 */
const storeDailyAlert = async ({
  db,
  subject,
  params: systemParams,
  at,
}: {
  readonly db: Database | Transaction;
  readonly subject: string;
  readonly params: SystemNotificationParams;
  readonly at: Date;
}): Promise<void> => {
  const localDate = localDateOf({ instant: at, zone: await readTimezone(db) });
  const { type, params } = notificationParamsSchema.parse({ type: 'system', params: systemParams });
  await createNotificationRepository(db).insertIfMissing({
    notification: {
      type,
      params,
      dedupeKey: `system:${subject}:${localDate}`,
      scheduledFor: at,
      expiresAt: new Date(at.getTime() + dailyAlertLifetimeMs),
      sportEventId: null,
    },
    now: at,
  });
};

/** Takes the transaction that records the failed backup, so neither is stored without the other. */
export const storeBackupFailureAlert = ({
  db,
  at,
}: {
  readonly db: Transaction;
  readonly at: Date;
}): Promise<void> =>
  storeDailyAlert({ db, subject: 'backup', params: { reason: 'backup_failed' }, at });

/**
 * One alert per source and local day. Inserting only a missing one also ends the loop in which an
 * alert about Telegram fails to be delivered through Telegram.
 */
export const createSourceOutageNotifier =
  (db: Database): SourceOutageNotifier =>
  ({ source, at }) =>
    storeDailyAlert({ db, subject: source, params: { reason: 'source_failing', source }, at });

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
