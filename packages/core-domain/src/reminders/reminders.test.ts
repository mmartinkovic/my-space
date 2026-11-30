import { describe, expect, it } from 'vitest';
import { planDeadlineReminders } from './reminders.ts';
import type { DeadlineReminderQuery } from './reminders.ts';

const baseQuery: DeadlineReminderQuery = {
  now: new Date('2026-11-30T10:00:00Z'),
  // Friday 2026-12-04 23:59 in Bratislava (CET).
  dueAt: new Date('2026-12-04T22:59:00Z'),
  zone: 'Europe/Bratislava',
  offsetsDays: null,
  defaultOffsetsDays: [3, 1],
  reminderTime: '08:00',
};

const plan = (overrides: Partial<DeadlineReminderQuery>): Array<[number, string]> =>
  planDeadlineReminders({ ...baseQuery, ...overrides }).map(({ offsetDays, sendAt }) => [
    offsetDays,
    sendAt.toISOString(),
  ]);

describe('planDeadlineReminders', () => {
  it('plans each default offset at the reminder time on the local day before the due date', () => {
    expect(plan({})).toEqual([
      [3, '2026-12-01T07:00:00.000Z'],
      [1, '2026-12-03T07:00:00.000Z'],
    ]);
  });

  it('expires every reminder at the due time', () => {
    const reminders = planDeadlineReminders(baseQuery);
    expect(reminders.map(({ expiresAt }) => expiresAt)).toEqual([baseQuery.dueAt, baseQuery.dueAt]);
  });

  it.each([
    [
      'created 2 days before the due date',
      '2026-12-02T10:00:00Z',
      [[1, '2026-12-03T07:00:00.000Z']],
    ],
    [
      'planned exactly at the reminder time',
      '2026-12-01T07:00:00Z',
      [[1, '2026-12-03T07:00:00.000Z']],
    ],
    [
      'planned one millisecond before it',
      '2026-12-01T06:59:59.999Z',
      [
        [3, '2026-12-01T07:00:00.000Z'],
        [1, '2026-12-03T07:00:00.000Z'],
      ],
    ],
    ['planned on the due day', '2026-12-04T10:00:00Z', []],
  ])('skips reminders that are not in the future (%s)', (_case, now, expected) => {
    expect(plan({ now: new Date(now) })).toEqual(expected);
  });

  it.each([
    [
      'due 07:30, before the reminder time',
      '2026-12-04T06:30:00Z',
      [[1, '2026-12-03T07:00:00.000Z']],
    ],
    [
      'due 00:30 local, still the previous day in UTC',
      '2026-12-04T23:30:00Z',
      [[1, '2026-12-04T07:00:00.000Z']],
    ],
  ])('counts days from the local due date (%s)', (_case, dueAt, expected) => {
    expect(plan({ dueAt: new Date(dueAt), defaultOffsetsDays: [1] })).toEqual(expected);
  });

  it.each([
    [
      'spring forward on 2027-03-28',
      { now: '2027-03-20T10:00:00Z', dueAt: '2027-03-30T21:59:00Z' },
      [
        [3, '2027-03-27T07:00:00.000Z'],
        [1, '2027-03-29T06:00:00.000Z'],
      ],
    ],
    [
      'fall back on 2027-10-31',
      { now: '2027-10-20T10:00:00Z', dueAt: '2027-11-02T11:00:00Z' },
      [
        [3, '2027-10-30T06:00:00.000Z'],
        [1, '2027-11-01T07:00:00.000Z'],
      ],
    ],
  ])('keeps the local reminder time across DST (%s)', (_case, { now, dueAt }, expected) => {
    expect(plan({ now: new Date(now), dueAt: new Date(dueAt) })).toEqual(expected);
  });

  it('uses the per-deadline offsets instead of the defaults', () => {
    expect(plan({ offsetsDays: [2] })).toEqual([[2, '2026-12-02T07:00:00.000Z']]);
  });

  it('plans nothing for an empty per-deadline override', () => {
    expect(plan({ offsetsDays: [] })).toEqual([]);
  });

  it('plans nothing when the defaults are empty and there is no override', () => {
    expect(plan({ defaultOffsetsDays: [] })).toEqual([]);
  });

  it('counts a repeated offset once and sorts by send time', () => {
    expect(plan({ offsetsDays: [1, 3, 1] })).toEqual([
      [3, '2026-12-01T07:00:00.000Z'],
      [1, '2026-12-03T07:00:00.000Z'],
    ]);
  });

  it('honours a custom reminder time', () => {
    expect(plan({ reminderTime: '19:30', defaultOffsetsDays: [1] })).toEqual([
      [1, '2026-12-03T18:30:00.000Z'],
    ]);
  });

  it.each([[0], [-1], [1.5], [Number.NaN]])('rejects the offset %s', (offset) => {
    expect(() => planDeadlineReminders({ ...baseQuery, offsetsDays: [offset] })).toThrow(
      RangeError,
    );
  });
});
