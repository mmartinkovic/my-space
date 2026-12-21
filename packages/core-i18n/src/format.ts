import type { Locale } from '@projectu/core-schemas';
import { intlTags } from './locale.ts';

type ZonedInput = {
  instant: Date;
  locale: Locale;
  /** IANA zone name, e.g. `Europe/Bratislava`. */
  timeZone: string;
};

const formatZoned = (
  { instant, locale, timeZone }: ZonedInput,
  style: Omit<Intl.DateTimeFormatOptions, 'timeZone'>,
): string => new Intl.DateTimeFormat(intlTags[locale], { ...style, timeZone }).format(instant);

export const formatDate = (input: ZonedInput): string =>
  formatZoned(input, { dateStyle: 'medium' });

export const formatTime = (input: ZonedInput): string => formatZoned(input, { timeStyle: 'short' });

export const formatDateTime = (input: ZonedInput): string =>
  formatZoned(input, { dateStyle: 'medium', timeStyle: 'short' });

/** The month and hour as `dateStyle: 'medium'` and `timeStyle: 'short'` write them. */
const monthAndHour = {
  sk: { month: 'numeric', hour: 'numeric' },
  en: { month: 'short', hour: '2-digit' },
} as const satisfies Record<Locale, Intl.DateTimeFormatOptions>;

/** Short weekday, date without the year, and time, for dates close to now ("pi 28. 11. 23:59"). */
export const formatWeekdayDateTime = (input: ZonedInput): string =>
  formatZoned(input, {
    weekday: 'short',
    day: 'numeric',
    minute: '2-digit',
    ...monthAndHour[input.locale],
  });

const relativeUnits = [
  { unit: 'day', seconds: 86_400 },
  { unit: 'hour', seconds: 3_600 },
  { unit: 'minute', seconds: 60 },
] as const;

/**
 * Elapsed time between `now` and `instant` in the largest whole unit (days, hours, minutes),
 * rounded towards zero; under a minute it reads as "now". It counts elapsed time, not calendar
 * days, so it never says "tomorrow".
 */
export const formatRelativeTime = ({
  instant,
  now,
  locale,
}: {
  instant: Date;
  now: Date;
  locale: Locale;
}): string => {
  const offset = (instant.getTime() - now.getTime()) / 1000;
  if (Number.isNaN(offset)) {
    throw new RangeError('Invalid time value');
  }
  const largest = relativeUnits.find(({ seconds }) => Math.abs(offset) >= seconds);
  if (largest === undefined) {
    return new Intl.RelativeTimeFormat(intlTags[locale], { numeric: 'auto' }).format(0, 'second');
  }
  return new Intl.RelativeTimeFormat(intlTags[locale]).format(
    Math.trunc(offset / largest.seconds),
    largest.unit,
  );
};

/** A `bigint` keeps every digit of counts beyond 2^53, such as the /64 subnets of an IPv6 network. */
export const formatNumber = ({
  value,
  locale,
}: {
  value: number | bigint;
  locale: Locale;
}): string => new Intl.NumberFormat(intlTags[locale]).format(value);

/** Money is stored as integer cents; the only currency is EUR. */
export const formatEuro = ({ cents, locale }: { cents: number; locale: Locale }): string =>
  new Intl.NumberFormat(intlTags[locale], { style: 'currency', currency: 'EUR' }).format(
    cents / 100,
  );

const largestByteUnit = { unit: 'terabyte', size: 1e12 } as const;

const byteUnits = [
  { unit: 'kilobyte', size: 1e3 },
  { unit: 'megabyte', size: 1e6 },
  { unit: 'gigabyte', size: 1e9 },
  largestByteUnit,
] as const;

/**
 * A size in decimal units (1 kB = 1000 B) with at most one decimal, in the smallest unit that
 * keeps the rounded number under 1000. Below 1 kB the unit is written out ("5 bytes"), because
 * the short English form has no plural.
 */
export const formatBytes = ({ bytes, locale }: { bytes: number; locale: Locale }): string => {
  if (!Number.isFinite(bytes) || bytes < 0) {
    throw new RangeError('Invalid byte count');
  }
  const tag = intlTags[locale];
  if (bytes < 1e3) {
    return new Intl.NumberFormat(tag, { style: 'unit', unit: 'byte', unitDisplay: 'long' }).format(
      bytes,
    );
  }
  const { unit, size } =
    byteUnits.find((candidate) => Math.round((bytes / candidate.size) * 10) / 10 < 1e3) ??
    largestByteUnit;
  return new Intl.NumberFormat(tag, { style: 'unit', unit, maximumFractionDigits: 1 }).format(
    bytes / size,
  );
};
