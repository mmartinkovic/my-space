import { describe, expect, it } from 'vitest';
import {
  renderDeadlineReminder,
  type ReminderDeadline,
  type RenderDeadlineReminderQuery,
} from './deadline.ts';

const deadline: ReminderDeadline = {
  title: 'Zadanie 3',
  dueAt: new Date('2026-11-27T22:59:00Z'),
  subjectCode: 'PRPR',
};

const render = (overrides: Partial<RenderDeadlineReminderQuery> = {}) =>
  renderDeadlineReminder({
    deadline,
    locale: 'sk',
    zone: 'Europe/Bratislava',
    now: new Date('2026-11-24T07:00:00Z'),
    ...overrides,
  });

const bodyAt = ({
  now,
  dueAt,
  ...overrides
}: { now: string; dueAt: string } & Partial<
  Pick<RenderDeadlineReminderQuery, 'locale' | 'zone'>
>) =>
  render({
    ...overrides,
    now: new Date(now),
    deadline: { ...deadline, dueAt: new Date(dueAt) },
  }).body;

describe('renderDeadlineReminder', () => {
  it.each([
    ['sk', 'PRPR', '📚 [PRPR] Zadanie 3', 'O 3 dni (pi 27. 11. 23:59)'],
    ['sk', null, '📚 Zadanie 3', 'O 3 dni (pi 27. 11. 23:59)'],
    ['en', 'PRPR', '📚 [PRPR] Zadanie 3', 'In 3 days (Fri 27 Nov, 23:59)'],
    ['en', null, '📚 Zadanie 3', 'In 3 days (Fri 27 Nov, 23:59)'],
  ] as const)(
    'names the deadline and opens the School page (%s, subject %s)',
    (locale, subjectCode, title, body) => {
      expect(render({ locale, deadline: { ...deadline, subjectCode } })).toStrictEqual({
        title,
        body,
        path: '/school',
      });
    },
  );

  it.each([
    ['5 days before', '2026-11-22T07:00:00Z', 'O 5 dní', 'In 5 days'],
    ['2 days before', '2026-11-25T07:00:00Z', 'O 2 dni', 'In 2 days'],
    ['the day before', '2026-11-26T07:00:00Z', 'Zajtra', 'Tomorrow'],
    ['the last minute of the day before', '2026-11-26T22:59:00Z', 'Zajtra', 'Tomorrow'],
    ['the first minute of the due day', '2026-11-26T23:00:00Z', 'Dnes', 'Today'],
    ['later on the due day', '2026-11-27T07:00:00Z', 'Dnes', 'Today'],
    ['at the due time', '2026-11-27T22:59:00Z', 'Po termíne', 'Overdue'],
    ['the day after', '2026-11-28T07:00:00Z', 'Po termíne', 'Overdue'],
  ])('counts calendar days from the send time (%s)', (_case, now, slovak, english) => {
    const dueAt = '2026-11-27T22:59:00Z';

    expect(bodyAt({ now, dueAt })).toBe(`${slovak} (pi 27. 11. 23:59)`);
    expect(bodyAt({ now, dueAt, locale: 'en' })).toBe(`${english} (Fri 27 Nov, 23:59)`);
  });

  it.each([
    [
      'spring, 71 elapsed hours',
      '2027-03-26T07:00:00Z',
      '2027-03-29T06:00:00Z',
      'O 3 dni (po 29. 3. 8:00)',
    ],
    [
      'spring, a due day of 23 hours',
      '2027-03-27T23:00:00Z',
      '2027-03-28T21:59:00Z',
      'Dnes (ne 28. 3. 23:59)',
    ],
    [
      'autumn, 73 elapsed hours',
      '2027-10-29T06:00:00Z',
      '2027-11-01T07:00:00Z',
      'O 3 dni (po 1. 11. 8:00)',
    ],
    [
      'autumn, more than 24 hours left on the same day',
      '2027-10-30T22:00:00Z',
      '2027-10-31T22:59:00Z',
      'Dnes (ne 31. 10. 23:59)',
    ],
  ])('counts a day of a DST change as one day (%s)', (_case, now, dueAt, body) => {
    expect(bodyAt({ now, dueAt })).toBe(body);
  });

  it('counts the days and shows the time in the given zone', () => {
    const query = { now: '2026-11-27T07:00:00Z', dueAt: '2026-11-27T22:59:00Z' };

    expect(bodyAt({ ...query, zone: 'Asia/Tokyo' })).toBe('Zajtra (so 28. 11. 7:59)');
  });

  it('rejects an invalid due time', () => {
    expect(() => render({ deadline: { ...deadline, dueAt: new Date('nope') } })).toThrow(
      RangeError,
    );
  });
});
