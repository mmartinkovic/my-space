export { isMatchdayPollDue, matchdayPollingCadence } from './football/polling.ts';
export type {
  EventStatus,
  MatchdayPollDueQuery,
  MatchdayPollingQuery,
  PolledMatch,
  PollingCadence,
  PollingIntervalMinutes,
} from './football/polling.ts';
export { decideDispatch, isQuietHoursExempt } from './notifications/dispatch-decision.ts';
export type {
  DispatchCandidate,
  DispatchDecision,
  DispatchDecisionQuery,
} from './notifications/dispatch-decision.ts';
export { isInQuietHours, nextQuietHoursEnd } from './quiet-hours/quiet-hours.ts';
export type { QuietHours, QuietHoursQuery } from './quiet-hours/quiet-hours.ts';
export { planDeadlineReminders } from './reminders/reminders.ts';
export type { DeadlineReminderQuery, PlannedReminder } from './reminders/reminders.ts';
export { startOfLocalDay, startOfLocalMonth, toUtcInstant } from './time/zone.ts';
export type { LocalDateTime, ZonedInstant } from './time/zone.ts';

/**
 * Exhaustiveness guard for `switch` over unions (CLAUDE.md): passing anything but `never`
 * is a type error, and reaching it at runtime throws.
 */
export const assertNever = (value: never): never => {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
};
