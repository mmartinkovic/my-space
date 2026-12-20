import type { Locale } from '@projectu/core-schemas';
import { getDictionary } from './dictionary.ts';

const millisecondsPerMinute = 60_000;
const minutesPerHour = 60;
const minutesPerDay = 24 * minutesPerHour;

type CountdownInput = {
  instant: Date;
  now: Date;
  locale: Locale;
};

/**
 * Time left until a due `instant` in its two largest units ("in 2 d 4 h", "in 3 h 20 min"), or
 * how long it has been overdue in the largest one ("overdue by 1 d"). It counts elapsed time, not
 * calendar days, rounded towards zero; less than a minute either way reads as "now".
 */
export const formatCountdown = ({ instant, now, locale }: CountdownInput): string => {
  const offset = instant.getTime() - now.getTime();
  if (Number.isNaN(offset)) {
    throw new RangeError('Invalid time value');
  }
  const { countdown } = getDictionary(locale);
  const totalMinutes = Math.floor(Math.abs(offset) / millisecondsPerMinute);
  const days = Math.floor(totalMinutes / minutesPerDay);
  const hours = Math.floor((totalMinutes % minutesPerDay) / minutesPerHour);
  const minutes = totalMinutes % minutesPerHour;

  const units = [
    { count: days, format: countdown.days },
    { count: hours, format: countdown.hours },
    { count: minutes, format: countdown.minutes },
  ];
  const largest = units.findIndex(({ count }) => count > 0);
  if (largest === -1) {
    return countdown.now;
  }
  const isOverdue = offset < 0;
  const amount = units
    .slice(largest, largest + (isOverdue ? 1 : 2))
    .filter(({ count }) => count > 0)
    .map(({ count, format }) => format({ count }))
    .join(' ');
  return isOverdue ? countdown.overdue({ amount }) : countdown.remaining({ amount });
};
