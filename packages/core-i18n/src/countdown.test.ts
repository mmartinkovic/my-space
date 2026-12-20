import { describe, expect, it } from 'vitest';
import { formatCountdown } from './index.ts';

const minute = 60;
const hour = 60 * minute;
const day = 24 * hour;

describe('formatCountdown', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const secondsFromNow = (seconds: number) => new Date(now.getTime() + seconds * 1000);

  it.each([
    { seconds: 0, sk: 'teraz', en: 'now' },
    { seconds: minute - 1, sk: 'teraz', en: 'now' },
    { seconds: minute, sk: 'o 1 min', en: 'in 1 min' },
    { seconds: hour - 1, sk: 'o 59 min', en: 'in 59 min' },
    { seconds: hour, sk: 'o 1 h', en: 'in 1 h' },
    { seconds: hour + minute, sk: 'o 1 h 1 min', en: 'in 1 h 1 min' },
    { seconds: 3 * hour + 20 * minute, sk: 'o 3 h 20 min', en: 'in 3 h 20 min' },
    { seconds: day - 1, sk: 'o 23 h 59 min', en: 'in 23 h 59 min' },
    { seconds: day, sk: 'o 1 d', en: 'in 1 d' },
    { seconds: day + hour - 1, sk: 'o 1 d', en: 'in 1 d' },
    { seconds: 2 * day + 4 * hour + 59 * minute, sk: 'o 2 d 4 h', en: 'in 2 d 4 h' },
    { seconds: 40 * day, sk: 'o 40 d', en: 'in 40 d' },
  ])('shows the two largest units of $seconds s left', ({ seconds, sk, en }) => {
    const instant = secondsFromNow(seconds);

    expect(formatCountdown({ instant, now, locale: 'sk' })).toBe(sk);
    expect(formatCountdown({ instant, now, locale: 'en' })).toBe(en);
  });

  it.each([
    { seconds: minute - 1, sk: 'teraz', en: 'now' },
    { seconds: minute, sk: '1 min po termíne', en: 'overdue by 1 min' },
    { seconds: hour - 1, sk: '59 min po termíne', en: 'overdue by 59 min' },
    { seconds: hour + 20 * minute, sk: '1 h po termíne', en: 'overdue by 1 h' },
    { seconds: day - 1, sk: '23 h po termíne', en: 'overdue by 23 h' },
    { seconds: day, sk: '1 d po termíne', en: 'overdue by 1 d' },
    { seconds: 3 * day - 1, sk: '2 d po termíne', en: 'overdue by 2 d' },
  ])('shows only the largest unit of $seconds s overdue', ({ seconds, sk, en }) => {
    const instant = secondsFromNow(-seconds);

    expect(formatCountdown({ instant, now, locale: 'sk' })).toBe(sk);
    expect(formatCountdown({ instant, now, locale: 'en' })).toBe(en);
  });

  it.each([
    { instant: new Date('nope'), now },
    { instant: now, now: new Date('nope') },
  ])('rejects an invalid date instead of reporting "now"', (input) => {
    expect(() => formatCountdown({ ...input, locale: 'en' })).toThrow(RangeError);
  });
});
