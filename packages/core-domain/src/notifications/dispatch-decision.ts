import type { NotificationParams } from '@projectu/core-schemas';
import { isInQuietHours, nextQuietHoursEnd } from '../quiet-hours/quiet-hours.ts';
import type { QuietHours } from '../quiet-hours/quiet-hours.ts';

/** A due notification as the dispatcher sees it: its type with params, and when it goes stale. */
export type DispatchCandidate = NotificationParams & {
  /** After this instant the notification is useless (e.g. kickoff); `null` = never stale. */
  expiresAt: Date | null;
};

export type DispatchDecisionQuery = {
  now: Date;
  /** IANA zone name, e.g. `Europe/Bratislava`. */
  zone: string;
  quietHours: QuietHours;
  notification: DispatchCandidate;
};

export type DispatchDecision =
  | { action: 'send' }
  /** Keep it pending with `scheduled_for = until` (the end of the current quiet window). */
  | { action: 'defer'; until: Date }
  | { action: 'expire' };

/**
 * Whether a notification ignores quiet hours (features/notifications.md "Default routing"):
 * the morning brief (explicitly scheduled) and `system` security events. Everything else,
 * including any type added later, is deferred.
 */
export const isQuietHoursExempt = (notification: NotificationParams): boolean =>
  notification.type === 'morning_brief' ||
  (notification.type === 'system' && notification.params.reason === 'security_event');

const assertValidInstant = (instant: Date, name: string): void => {
  if (Number.isNaN(instant.getTime())) {
    throw new RangeError(`Invalid ${name}`);
  }
};

/**
 * What the dispatcher does with a due notification at `now` (ARCHITECTURE.md §5, steps 1–2):
 * expire it once `expiresAt <= now`; inside quiet hours, unless its type is exempt, defer it to
 * the end of the window, or expire it when that end is not before `expiresAt` (it would be stale
 * on arrival); otherwise send it.
 *
 * @throws RangeError for an invalid `now` or `expiresAt`, a malformed quiet-hours time or an
 * unknown zone.
 */
export const decideDispatch = ({
  now,
  zone,
  quietHours,
  notification,
}: DispatchDecisionQuery): DispatchDecision => {
  assertValidInstant(now, 'now');
  const { expiresAt } = notification;
  if (expiresAt !== null) {
    assertValidInstant(expiresAt, 'expiresAt');
  }
  if (expiresAt !== null && expiresAt <= now) {
    return { action: 'expire' };
  }
  if (isQuietHoursExempt(notification) || !isInQuietHours({ now, zone, quietHours })) {
    return { action: 'send' };
  }
  const until = nextQuietHoursEnd({ now, zone, quietHours });
  return expiresAt !== null && until >= expiresAt
    ? { action: 'expire' }
    : { action: 'defer', until };
};
