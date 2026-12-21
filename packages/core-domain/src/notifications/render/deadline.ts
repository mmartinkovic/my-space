import { formatWeekdayDateTime, getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { localDateOf } from '../../time/zone.ts';

const millisecondsPerDay = 86_400_000;

/** The deadline as it is at send time. */
export type ReminderDeadline = {
  title: string;
  dueAt: Date;
  /** `null` = the deadline has no subject. */
  subjectCode: string | null;
};

export type RenderDeadlineReminderQuery = {
  deadline: ReminderDeadline;
  locale: Locale;
  /** IANA zone the due time is shown in and the days are counted in. */
  zone: string;
  /** Send time, which quiet hours may have moved past the planned one. */
  now: Date;
};

/** Plain text, the same on both channels: the Telegram channel still has to escape it as HTML. */
export type RenderedDeadlineReminder = {
  title: string;
  body: string;
  /** Page of the app a tap on the push opens. */
  path: '/school';
};

type TimeLeftQuery = Omit<RenderDeadlineReminderQuery, 'deadline'> & { dueAt: Date };

/** Midnights between now and the due time in the zone, so a 23 or 25 hour day counts as one. */
const calendarDaysLeft = ({ dueAt, zone, now }: Omit<TimeLeftQuery, 'locale'>): number =>
  (Date.parse(localDateOf({ instant: dueAt, zone })) -
    Date.parse(localDateOf({ instant: now, zone }))) /
  millisecondsPerDay;

const timeLeft = ({ locale, ...query }: TimeLeftQuery): string => {
  const { duration, notifications } = getDictionary(locale);
  const texts = notifications.deadline;
  if (query.dueAt <= query.now) {
    return texts.overdue;
  }
  const days = calendarDaysLeft(query);
  if (days === 0) {
    return texts.today;
  }
  return days === 1 ? texts.tomorrow : texts.inDays({ amount: duration.days({ count: days }) });
};

/**
 * Texts of a `deadline_reminder` (features/deadlines.md "Rules"), e.g. "📚 [PRPR] Zadanie 3" with
 * "O 3 dni (pi 28. 11. 23:59)". Whole calendar days stay true for the rest of the day, however
 * late the message is read.
 */
export const renderDeadlineReminder = ({
  deadline: { title, dueAt, subjectCode },
  ...context
}: RenderDeadlineReminderQuery): RenderedDeadlineReminder => {
  const { locale, zone } = context;
  const due = formatWeekdayDateTime({ instant: dueAt, locale, timeZone: zone });
  return {
    title: subjectCode === null ? `📚 ${title}` : `📚 [${subjectCode}] ${title}`,
    body: `${timeLeft({ ...context, dueAt })} (${due})`,
    path: '/school',
  };
};
