import { decideDispatch } from '@projectu/core-domain';
import {
  type Channel,
  type Locale,
  type NotificationParams,
  notificationParamsSchema,
} from '@projectu/core-schemas';
import type { Database } from '../../db/client.ts';
import type { InlineKeyboard } from '../../integrations/telegram/client.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import {
  createDispatchRepository,
  type DeliveryResult,
  type DispatchRepository,
  type DispatchSettings,
} from './dispatch.repository.ts';
import type { NotificationRow } from './repository.ts';

/** Notifications claimed by one tick; more of them wait for the next minute. */
const claimLimit = 20;
/** Waits after the 1st, 2nd and 3rd failed attempt; the 4th failure is final. */
const retryDelaysMinutes = [1, 5, 15] as const;
const maxAttempts = retryDelaysMinutes.length + 1;
/**
 * A notification still `sending` after this long was left behind by a process that died. Longer
 * than a tick can take (`dispatchExpireInSeconds` in dispatch.job.ts), so a slow one is safe.
 */
const interruptedAfterMs = 10 * 60_000;

/** A notification as its renderer gets it: `{ type, params }` parsed, and what it is about. */
export type DispatchedNotification = NotificationParams &
  Pick<NotificationRow, 'id' | 'sportEventId'>;

/** Rendered texts per channel: spoiler rule and language already applied. */
export type NotificationContent = {
  readonly webPush: {
    readonly title: string;
    readonly body: string;
    /** Page of the app opened by a tap. */
    readonly path: `/${string}`;
    /** New number on the app icon; without it the badge stays as it is. */
    readonly appBadge?: number;
  };
  /** Plain text: the channel escapes it and shortens what is too long. */
  readonly telegram: {
    readonly title: string;
    readonly body: string;
    readonly keyboard?: InlineKeyboard;
  };
};

/**
 * Loads the current facts and renders the texts right before sending. `undefined` = the type has
 * no renderer. Throwing fails the attempt, which is retried.
 */
export type NotificationRenderer = (input: {
  readonly notification: DispatchedNotification;
  readonly locale: Locale;
  /** IANA zone the times are shown in. */
  readonly zone: string;
  readonly now: Date;
}) => Promise<NotificationContent | undefined>;

/** Nothing plans notifications yet; every planner brings the renderer of its types. */
export const renderNoNotification: NotificationRenderer = () => Promise.resolve(undefined);

/** Sends one rendered notification; a delivery that fails is a result, not an exception. */
export type NotificationChannel = (message: {
  readonly content: NotificationContent;
  readonly locale: Locale;
  readonly expiresAt: Date | null;
  readonly log: JobLogger;
}) => Promise<DeliveryResult>;

export type DispatcherOptions = {
  readonly db: Database;
  readonly render: NotificationRenderer;
  /** The channels this server is configured for. */
  readonly channels: Readonly<Partial<Record<Channel, NotificationChannel>>>;
  readonly clock: () => Date;
};

/** Handles the notifications due now; safe to run concurrently. */
export type Dispatcher = (input: {
  /** Aborted = start no further notification and give the claimed ones back. */
  readonly signal: AbortSignal;
  readonly log: JobLogger;
}) => Promise<void>;

/** A notification marked `sending` by this tick. */
type ClaimedNotification = {
  readonly notification: DispatchedNotification;
  readonly expiresAt: Date | null;
  /** Attempts started so far, including this one. */
  readonly attempts: number;
  readonly enabledChannels: readonly Channel[];
};

const claimOne = async ({
  repository,
  row,
  settings,
  enabledChannels,
  now,
  log,
}: {
  readonly repository: DispatchRepository;
  readonly row: NotificationRow;
  readonly settings: DispatchSettings;
  readonly enabledChannels: readonly Channel[];
  readonly now: Date;
  readonly log: JobLogger;
}): Promise<ClaimedNotification | undefined> => {
  const { id, type, sportEventId, expiresAt } = row;
  const fields = { notificationId: id, type };
  if (row.status === 'sending') {
    // It may have reached a channel without the delivery being recorded; that one sends again.
    log.warn({ ...fields, attempts: row.attempts }, 'resuming interrupted notification');
  }
  const typed = notificationParamsSchema.safeParse({ type, params: row.params });
  if (!typed.success) {
    log.error({ ...fields, err: typed.error }, 'notification has invalid params');
    await repository.update({
      id,
      values: { status: 'failed', lastError: 'Invalid notification params' },
      now,
    });
    return undefined;
  }

  const decision = decideDispatch({
    now,
    zone: settings.timezone,
    quietHours: { start: settings.quietHoursStart, end: settings.quietHoursEnd },
    notification: { ...typed.data, expiresAt },
  });
  if (decision.action === 'expire') {
    await repository.update({ id, values: { status: 'expired' }, now });
    log.info(fields, 'notification expired');
    return undefined;
  }
  if (decision.action === 'defer') {
    await repository.update({
      id,
      values: { status: 'pending', scheduledFor: decision.until },
      now,
    });
    log.info({ ...fields, until: decision.until }, 'notification deferred by quiet hours');
    return undefined;
  }
  if (enabledChannels.length === 0) {
    await repository.update({ id, values: { status: 'expired' }, now });
    log.info(fields, 'notification type has no enabled channel');
    return undefined;
  }
  // Only reachable when every attempt was interrupted: this notification may be the reason.
  if (row.attempts >= maxAttempts) {
    await repository.update({
      id,
      values: { status: 'failed', lastError: 'Interrupted while sending' },
      now,
    });
    log.error({ ...fields, attempts: row.attempts }, 'notification failed');
    return undefined;
  }

  const attempts = row.attempts + 1;
  await repository.update({ id, values: { status: 'sending', attempts }, now });
  return {
    notification: { ...typed.data, id, sportEventId },
    expiresAt,
    attempts,
    enabledChannels,
  };
};

/**
 * The notification dispatcher (ARCHITECTURE.md §5). One transaction decides what happens to every
 * due notification and marks those to send as `sending`; sending follows after the commit, so no
 * lock is held during a request. Each channel is recorded before it is sent, and one that has
 * delivered is never used again for the same notification.
 */
export const createDispatcher = ({
  db,
  render,
  channels,
  clock,
}: DispatcherOptions): Dispatcher => {
  const repository = createDispatchRepository(db);

  const claimDue = (log: JobLogger) =>
    db.transaction(async (transaction) => {
      const claims = createDispatchRepository(transaction);
      const now = clock();
      const settings = await claims.readSettings();
      const rows = await claims.lockDue({
        now,
        interruptedBefore: new Date(now.getTime() - interruptedAfterMs),
        limit: claimLimit,
      });
      const claimed: ClaimedNotification[] = [];
      if (rows.length === 0) {
        return { settings, claimed };
      }
      const channelsByType = await claims.enabledChannels();
      for (const row of rows) {
        const claim = await claimOne({
          repository: claims,
          row,
          settings,
          enabledChannels: channelsByType.get(row.type) ?? [],
          now,
          log,
        });
        if (claim !== undefined) {
          claimed.push(claim);
        }
      }
      return { settings, claimed };
    });

  const sendTo = async (
    channel: Channel,
    message: Parameters<NotificationChannel>[0],
  ): Promise<DeliveryResult> => {
    const send = channels[channel];
    if (send === undefined) {
      return { status: 'failed', error: 'Channel is not configured' };
    }
    try {
      return await send(message);
    } catch (error: unknown) {
      message.log.error({ channel, err: error }, 'notification channel failed');
      return { status: 'failed', error: 'Channel failed unexpectedly' };
    }
  };

  /** Sends to every enabled channel. `undefined` = delivered by at least one, else the reason. */
  const deliver = async ({
    claim: { notification, expiresAt, enabledChannels },
    content,
    locale,
    log,
  }: {
    readonly claim: ClaimedNotification;
    readonly content: NotificationContent;
    readonly locale: Locale;
    readonly log: JobLogger;
  }): Promise<string | undefined> => {
    const errors: string[] = [];
    for (const channel of enabledChannels) {
      const key = { notificationId: notification.id, channel };
      if (!(await repository.startDelivery({ ...key, now: clock() }))) {
        continue;
      }
      const result = await sendTo(channel, { content, locale, expiresAt, log });
      await repository.finishDelivery({ ...key, result });
      if (result.status === 'failed') {
        log.warn({ ...key, reason: result.error }, 'notification delivery failed');
        errors.push(`${channel}: ${result.error}`);
      }
    }
    return errors.length === enabledChannels.length ? errors.join('; ') : undefined;
  };

  /** Runs one attempt. `undefined` = delivered, else why nothing was. */
  const attempt = async ({
    claim,
    settings: { locale, timezone },
    log,
  }: {
    readonly claim: ClaimedNotification;
    readonly settings: DispatchSettings;
    readonly log: JobLogger;
  }): Promise<string | undefined> => {
    const { notification } = claim;
    let content: NotificationContent | undefined;
    try {
      content = await render({ notification, locale, zone: timezone, now: clock() });
    } catch (error: unknown) {
      log.error({ notificationId: notification.id, err: error }, 'notification rendering failed');
      return 'Rendering failed';
    }
    return content === undefined
      ? `No renderer for "${notification.type}"`
      : deliver({ claim, content, locale, log });
  };

  const recordFailedAttempt = async ({
    claim: { notification, expiresAt, attempts },
    error,
    log,
  }: {
    readonly claim: ClaimedNotification;
    readonly error: string;
    readonly log: JobLogger;
  }): Promise<void> => {
    const { id, type } = notification;
    const now = clock();
    const delayMinutes = retryDelaysMinutes[attempts - 1];
    const retryAt =
      delayMinutes === undefined ? undefined : new Date(now.getTime() + delayMinutes * 60_000);
    const fields = { notificationId: id, type, attempts, reason: error };
    // A retry after the expiry would never be sent; `failed` says more than `expired`.
    if (retryAt === undefined || (expiresAt !== null && retryAt >= expiresAt)) {
      await repository.update({ id, values: { status: 'failed', lastError: error }, now });
      log.error(fields, 'notification failed');
      return;
    }
    await repository.update({
      id,
      values: { status: 'pending', scheduledFor: retryAt, lastError: error },
      now,
    });
    log.warn({ ...fields, retryAt }, 'notification will be retried');
  };

  const dispatchOne = async (input: {
    readonly claim: ClaimedNotification;
    readonly settings: DispatchSettings;
    readonly log: JobLogger;
  }): Promise<void> => {
    const { claim, log } = input;
    const { id, type } = claim.notification;
    const error = await attempt(input);
    if (error !== undefined) {
      await recordFailedAttempt({ claim, error, log });
      return;
    }
    const now = clock();
    await repository.update({ id, values: { status: 'sent', sentAt: now }, now });
    log.info({ notificationId: id, type, attempts: claim.attempts }, 'notification sent');
  };

  return async ({ signal, log }) => {
    const { settings, claimed } = await claimDue(log);
    for (const [index, claim] of claimed.entries()) {
      if (signal.aborted) {
        const ids = claimed.slice(index).map(({ notification }) => notification.id);
        await repository.release({ ids, now: clock() });
        log.info({ notificationIds: ids }, 'dispatch stopped early, notifications released');
        return;
      }
      try {
        await dispatchOne({ claim, settings, log });
      } catch (error: unknown) {
        // The database refused a write: the row stays `sending` and is resumed as interrupted.
        log.error(
          { notificationId: claim.notification.id, err: error },
          'notification dispatch interrupted',
        );
      }
    }
  };
};
