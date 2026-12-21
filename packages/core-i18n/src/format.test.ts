import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDate,
  formatDateTime,
  formatEuro,
  formatNumber,
  formatRelativeTime,
  formatTime,
  formatWeekdayDateTime,
} from './index.ts';

const timeZone = 'Europe/Bratislava';

/** `Intl` separates thousands and currency signs with a no-break space. */
const nbsp = ' ';

describe('date and time formatting', () => {
  const instant = new Date('2026-11-26T17:30:00Z');

  it.each([
    { locale: 'sk', date: '26. 11. 2026', dateTime: '26. 11. 2026, 18:30' },
    { locale: 'en', date: '26 Nov 2026', dateTime: '26 Nov 2026, 18:30' },
  ] as const)('formats in the given zone ($locale)', ({ locale, date, dateTime }) => {
    expect(formatDate({ instant, locale, timeZone })).toBe(date);
    expect(formatTime({ instant, locale, timeZone })).toBe('18:30');
    expect(formatDateTime({ instant, locale, timeZone })).toBe(dateTime);
  });

  it('moves to the next day when the zone is ahead of UTC', () => {
    const lateEvening = new Date('2026-12-31T23:30:00Z');

    expect(formatDateTime({ instant: lateEvening, locale: 'en', timeZone })).toBe(
      '1 Jan 2027, 00:30',
    );
    expect(formatDateTime({ instant: lateEvening, locale: 'en', timeZone: 'UTC' })).toBe(
      '31 Dec 2026, 23:30',
    );
  });

  it.each([
    { utc: '2027-03-28T00:59:00Z', local: '1:59' },
    { utc: '2027-03-28T01:00:00Z', local: '3:00' },
    { utc: '2027-10-31T00:30:00Z', local: '2:30' },
    { utc: '2027-10-31T01:30:00Z', local: '2:30' },
  ])('follows daylight saving time at $utc', ({ utc, local }) => {
    expect(formatTime({ instant: new Date(utc), locale: 'sk', timeZone })).toBe(local);
  });
});

describe('formatWeekdayDateTime', () => {
  it.each([
    { utc: '2026-11-27T22:59:00Z', sk: 'pi 27. 11. 23:59', en: 'Fri 27 Nov, 23:59' },
    { utc: '2026-07-15T06:05:00Z', sk: 'st 15. 7. 8:05', en: 'Wed 15 Jul, 08:05' },
    { utc: '2026-12-31T23:30:00Z', sk: 'pi 1. 1. 0:30', en: 'Fri 1 Jan, 00:30' },
  ])('gives the weekday, date and time in the zone at $utc', ({ utc, sk, en }) => {
    const instant = new Date(utc);

    expect(formatWeekdayDateTime({ instant, locale: 'sk', timeZone })).toBe(sk);
    expect(formatWeekdayDateTime({ instant, locale: 'en', timeZone })).toBe(en);
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const secondsFromNow = (seconds: number) => new Date(now.getTime() + seconds * 1000);

  it.each([
    { seconds: 0, sk: 'teraz', en: 'now' },
    { seconds: 59, sk: 'teraz', en: 'now' },
    { seconds: -59, sk: 'teraz', en: 'now' },
    { seconds: 60, sk: 'o 1 minútu', en: 'in 1 minute' },
    { seconds: 3_599, sk: 'o 59 minút', en: 'in 59 minutes' },
    { seconds: -3 * 3_600, sk: 'pred 3 hodinami', en: '3 hours ago' },
    { seconds: 47 * 3_600, sk: 'o 1 deň', en: 'in 1 day' },
    { seconds: 3 * 86_400, sk: 'o 3 dni', en: 'in 3 days' },
    { seconds: -5 * 86_400, sk: 'pred 5 dňami', en: '5 days ago' },
  ])('describes an offset of $seconds s', ({ seconds, sk, en }) => {
    const instant = secondsFromNow(seconds);

    expect(formatRelativeTime({ instant, now, locale: 'sk' })).toBe(sk);
    expect(formatRelativeTime({ instant, now, locale: 'en' })).toBe(en);
  });

  it('rejects an invalid date instead of reporting "now"', () => {
    expect(() => formatRelativeTime({ instant: new Date('nope'), now, locale: 'en' })).toThrow(
      RangeError,
    );
  });
});

describe('number and currency formatting', () => {
  it('formats numbers with the locale separators', () => {
    expect(formatNumber({ value: 12_345.5, locale: 'sk' })).toBe(`12${nbsp}345,5`);
    expect(formatNumber({ value: 12_345.5, locale: 'en' })).toBe('12,345.5');
  });

  it('formats a bigint without losing digits', () => {
    expect(formatNumber({ value: 1n << 64n, locale: 'sk' })).toBe(
      ['18', '446', '744', '073', '709', '551', '616'].join(nbsp),
    );
    expect(formatNumber({ value: 1n << 64n, locale: 'en' })).toBe('18,446,744,073,709,551,616');
  });

  it.each([
    { cents: 0, sk: `0,00${nbsp}€`, en: '€0.00' },
    { cents: -5, sk: `-0,05${nbsp}€`, en: '-€0.05' },
    { cents: 123_456_750, sk: `1${nbsp}234${nbsp}567,50${nbsp}€`, en: '€1,234,567.50' },
  ])('formats $cents cents as euros', ({ cents, sk, en }) => {
    expect(formatEuro({ cents, locale: 'sk' })).toBe(sk);
    expect(formatEuro({ cents, locale: 'en' })).toBe(en);
  });
});

describe('formatBytes', () => {
  it.each([
    { bytes: 0, sk: '0 bajtov', en: '0 bytes' },
    { bytes: 1, sk: '1 bajt', en: '1 byte' },
    { bytes: 999, sk: '999 bajtov', en: '999 bytes' },
    { bytes: 1_000, sk: '1 kB', en: '1 kB' },
    { bytes: 1_550, sk: '1,6 kB', en: '1.6 kB' },
    { bytes: 999_949, sk: '999,9 kB', en: '999.9 kB' },
    { bytes: 999_950, sk: '1 MB', en: '1 MB' },
    { bytes: 12_345_678, sk: '12,3 MB', en: '12.3 MB' },
    { bytes: 7_800_000_000, sk: '7,8 GB', en: '7.8 GB' },
    { bytes: 1_234_500_000_000_000, sk: `1${nbsp}234,5 TB`, en: '1,234.5 TB' },
  ])('formats $bytes bytes', ({ bytes, sk, en }) => {
    expect(formatBytes({ bytes, locale: 'sk' })).toBe(sk);
    expect(formatBytes({ bytes, locale: 'en' })).toBe(en);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('rejects %s', (bytes) => {
    expect(() => formatBytes({ bytes, locale: 'en' })).toThrow(RangeError);
  });
});
