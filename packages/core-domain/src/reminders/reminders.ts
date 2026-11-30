import { addLocalDays, localDateOf, toUtcInstant } from '../time/zone.ts';

export type DeadlineReminderQuery = {
  now: Date;
  dueAt: Date;
  /** IANA zone name, e.g. `Europe/Bratislava`. */
  zone: string;
  /** Per-deadline offsets in whole days; `null` falls back to `defaultOffsetsDays`, `[]` means none. */
  offsetsDays: readonly number[] | null;
  /** Offsets from settings (`deadline_reminder_offsets_days`). */
  defaultOffsetsDays: readonly number[];
  /** Wall-clock time of every reminder, `HH:mm` or `HH:mm:ss` (`deadline_reminder_time`). */
  reminderTime: string;
};

export type PlannedReminder = {
  offsetDays: number;
  sendAt: Date;
  expiresAt: Date;
};

const assertValidOffset = (offset: number): void => {
  if (!Number.isInteger(offset) || offset < 1) {
    throw new RangeError(`Reminder offset must be a whole number of days ≥ 1: ${String(offset)}`);
  }
};

/**
 * Reminders for a deadline: for each offset N, the local date of `dueAt` minus N days at
 * `reminderTime` in `zone`, converted to UTC (wall-clock time kept across DST). A reminder is
 * left out when it is not after `now` or not before `dueAt`; duplicate offsets count once.
 * Every reminder expires at `dueAt`. The result is sorted by `sendAt`.
 *
 * @throws RangeError for an offset that is not a whole number ≥ 1, a malformed time, an unknown
 * zone or an invalid instant.
 */
export const planDeadlineReminders = (query: DeadlineReminderQuery): PlannedReminder[] => {
  const { now, dueAt, zone, reminderTime } = query;
  const offsets = [...new Set(query.offsetsDays ?? query.defaultOffsetsDays)];
  offsets.forEach(assertValidOffset);
  const dueDate = localDateOf({ instant: dueAt, zone });
  return offsets
    .map((offsetDays) => ({
      offsetDays,
      sendAt: toUtcInstant({
        localDate: addLocalDays(dueDate, -offsetDays),
        localTime: reminderTime,
        zone,
      }),
      expiresAt: dueAt,
    }))
    .filter(({ sendAt }) => sendAt > now && sendAt < dueAt)
    .sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime());
};
