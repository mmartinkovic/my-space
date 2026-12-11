import { isDeepStrictEqual } from 'node:util';
import { assertNever } from '@projectu/core-domain';
import { type NotificationParams, notificationParamsSchema } from '@projectu/core-schemas';
import type { Database, Transaction } from '../../db/client.ts';
import {
  createNotificationRepository,
  type NotificationRow,
  type PlannedNotificationValues,
} from './repository.ts';

/** A notification a planner wants to exist, with its `{ type, params }` typed per type. */
export type DesiredNotification = NotificationParams & {
  readonly dedupeKey: string;
  /** UTC instant to send at. */
  readonly scheduledFor: Date;
  /** `null` = never expires. */
  readonly expiresAt: Date | null;
  /**
   * The sport event of a kickoff/session reminder or result (required for those types by
   * `notification_sport_event_check`); `null` for every other type.
   */
  readonly sportEventId: string | null;
};

/** The stored state the planner compares against. */
export type ExistingNotification = Pick<
  NotificationRow,
  'id' | 'status' | 'type' | 'dedupeKey' | 'scheduledFor' | 'expiresAt' | 'sportEventId' | 'params'
>;

/** One write that brings the stored notifications of a scope to the desired state. */
export type NotificationChange =
  | { readonly kind: 'insert'; readonly notification: PlannedNotificationValues }
  | {
      readonly kind: 'reschedule';
      readonly id: string;
      readonly notification: PlannedNotificationValues;
    }
  | {
      readonly kind: 'revive';
      readonly id: string;
      readonly notification: PlannedNotificationValues;
    }
  | { readonly kind: 'cancel'; readonly id: string };

/** How many notifications of the scope each kind of change touched. */
export type PlanSummary = Readonly<Record<NotificationChange['kind'], number>>;

/** `true` when the dedupe key equals the scope or continues it after a `:`. */
export const isInScope = ({ scope, dedupeKey }: { scope: string; dedupeKey: string }): boolean =>
  dedupeKey === scope || dedupeKey.startsWith(`${scope}:`);

const isValidDate = (date: Date): boolean => !Number.isNaN(date.getTime());

const sameInstant = (left: Date | null, right: Date | null): boolean =>
  left === null || right === null ? left === right : left.getTime() === right.getTime();

const hasSamePlan = (existing: ExistingNotification, desired: PlannedNotificationValues): boolean =>
  existing.type === desired.type &&
  sameInstant(existing.scheduledFor, desired.scheduledFor) &&
  sameInstant(existing.expiresAt, desired.expiresAt) &&
  existing.sportEventId === desired.sportEventId &&
  isDeepStrictEqual(existing.params, desired.params);

const isExpired = ({ expiresAt }: PlannedNotificationValues, now: Date): boolean =>
  expiresAt !== null && expiresAt.getTime() <= now.getTime();

/**
 * Checks the planner's input and returns the values to store. A wrong key, date or params is a
 * bug in the calling planner, so it throws instead of skipping the notification.
 */
const toPlannedValues = ({
  scope,
  desired,
}: {
  scope: string;
  desired: readonly DesiredNotification[];
}): readonly PlannedNotificationValues[] => {
  if (scope === '' || scope.endsWith(':')) {
    throw new RangeError(`Invalid notification scope "${scope}"`);
  }
  const seenKeys = new Set<string>();
  return desired.map(({ dedupeKey, scheduledFor, expiresAt, sportEventId, ...typed }) => {
    if (!isInScope({ scope, dedupeKey })) {
      throw new RangeError(`Dedupe key "${dedupeKey}" is outside the scope "${scope}"`);
    }
    if (seenKeys.has(dedupeKey)) {
      throw new RangeError(`Dedupe key "${dedupeKey}" is desired twice`);
    }
    seenKeys.add(dedupeKey);
    if (!isValidDate(scheduledFor) || (expiresAt !== null && !isValidDate(expiresAt))) {
      throw new RangeError(`Invalid date in the notification "${dedupeKey}"`);
    }
    const { type, params } = notificationParamsSchema.parse(typed);
    return { type, dedupeKey, scheduledFor, expiresAt, sportEventId, params };
  });
};

/**
 * Compares the stored notifications of a scope with the desired ones (ARCHITECTURE.md §5):
 * - a new key is inserted as pending;
 * - a pending notification whose time, expiry or params changed is rescheduled;
 * - a cancelled notification that is desired again is revived as pending;
 * - a pending notification that is no longer desired is cancelled;
 * - sending, sent, failed and expired notifications are final and never touched.
 * A desired notification that has already expired at `now` counts as not desired: it is not
 * inserted, and a pending one is cancelled.
 */
export const planChanges = ({
  existing,
  desired,
  now,
}: {
  existing: readonly ExistingNotification[];
  desired: readonly PlannedNotificationValues[];
  now: Date;
}): readonly NotificationChange[] => {
  const live = desired.filter((notification) => !isExpired(notification, now));
  const liveKeys = new Set(live.map(({ dedupeKey }) => dedupeKey));
  const existingByKey = new Map(existing.map((row) => [row.dedupeKey, row]));

  const upserts = live.flatMap((notification): NotificationChange[] => {
    const stored = existingByKey.get(notification.dedupeKey);
    if (stored === undefined) {
      return [{ kind: 'insert', notification }];
    }
    if (stored.status === 'cancelled') {
      return [{ kind: 'revive', id: stored.id, notification }];
    }
    if (stored.status === 'pending' && !hasSamePlan(stored, notification)) {
      return [{ kind: 'reschedule', id: stored.id, notification }];
    }
    return [];
  });
  const cancellations = existing
    .filter((row) => row.status === 'pending' && !liveKeys.has(row.dedupeKey))
    .map((row): NotificationChange => ({ kind: 'cancel', id: row.id }));

  return [...upserts, ...cancellations];
};

const summarise = (changes: readonly NotificationChange[]): PlanSummary => {
  const count = (kind: NotificationChange['kind']) =>
    changes.filter((change) => change.kind === kind).length;
  return {
    insert: count('insert'),
    reschedule: count('reschedule'),
    revive: count('revive'),
    cancel: count('cancel'),
  };
};

/**
 * Makes the stored notifications of a scope match the desired ones, idempotently: a re-run with
 * the same input changes nothing. The scope is a dedupe-key prefix ending at a `:` boundary, for
 * example `football:kickoff:{matchId}` or `deadline:{deadlineId}`; every desired key must lie in
 * it, and stored notifications of the scope that are not desired are cancelled. Runs in its own
 * transaction, or in a savepoint when `db` is the caller's transaction.
 */
export const upsertDesired = async ({
  db,
  scope,
  desired,
  now,
}: {
  db: Database | Transaction;
  scope: string;
  desired: readonly DesiredNotification[];
  now: Date;
}): Promise<PlanSummary> => {
  if (!isValidDate(now)) {
    throw new RangeError('Invalid now');
  }
  const planned = toPlannedValues({ scope, desired });

  return db.transaction(async (transaction) => {
    const repository = createNotificationRepository(transaction);
    await repository.lockScope(scope);
    const changes = planChanges({
      existing: await repository.findInScope(scope),
      desired: planned,
      now,
    });

    // A scope holds a handful of notifications, so one statement per change is cheap.
    for (const change of changes) {
      switch (change.kind) {
        case 'insert':
          await repository.insertPending({ notification: change.notification, now });
          break;
        case 'reschedule':
          await repository.reschedule({ id: change.id, notification: change.notification, now });
          break;
        case 'revive':
          await repository.revive({ id: change.id, notification: change.notification, now });
          break;
        case 'cancel':
          await repository.cancelPending({ id: change.id, now });
          break;
        default:
          assertNever(change);
      }
    }

    return summarise(changes);
  });
};
