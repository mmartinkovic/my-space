import { describe, expect, it } from 'vitest';
import {
  type ExistingNotification,
  isInScope,
  type NotificationChange,
  planChanges,
} from './planner.ts';
import type { PlannedNotificationValues } from './repository.ts';

const now = new Date('2026-12-11T10:00:00Z');
const kickoff = new Date('2026-12-13T16:30:00Z');

const planned = (
  minutesBefore: number,
  overrides: Partial<PlannedNotificationValues> = {},
): PlannedNotificationValues => ({
  type: 'football_kickoff',
  dedupeKey: `football:kickoff:m1:${String(minutesBefore)}`,
  scheduledFor: new Date(kickoff.getTime() - minutesBefore * 60_000),
  expiresAt: kickoff,
  sportEventId: 'event-1',
  params: { minutesBefore },
  ...overrides,
});

const stored = (
  minutesBefore: number,
  overrides: Partial<ExistingNotification> = {},
): ExistingNotification => ({
  ...planned(minutesBefore),
  id: `id-${String(minutesBefore)}`,
  status: 'pending',
  ...overrides,
});

describe('isInScope', () => {
  it.each([
    { scope: 'deadline:1', dedupeKey: 'deadline:1:7', expected: true },
    { scope: 'deadline:1', dedupeKey: 'deadline:1', expected: true },
    { scope: 'deadline:1', dedupeKey: 'deadline:12:7', expected: false },
    { scope: 'deadline:1', dedupeKey: 'deadline:', expected: false },
    { scope: 'brief', dedupeKey: 'brief:2026-12-12', expected: true },
    { scope: 'brief', dedupeKey: 'budget:c1:2026-12:80', expected: false },
  ])('$dedupeKey in $scope → $expected', ({ scope, dedupeKey, expected }) => {
    expect(isInScope({ scope, dedupeKey })).toBe(expected);
  });
});

describe('planChanges', () => {
  const moved = new Date(kickoff.getTime() + 2 * 60 * 60_000);
  const cases: readonly {
    readonly name: string;
    readonly existing: readonly ExistingNotification[];
    readonly desired: readonly PlannedNotificationValues[];
    readonly expected: readonly NotificationChange[];
  }[] = [
    {
      name: 'inserts a new key',
      existing: [],
      desired: [planned(60)],
      expected: [{ kind: 'insert', notification: planned(60) }],
    },
    {
      name: 'leaves an unchanged pending notification alone',
      existing: [stored(60)],
      desired: [planned(60)],
      expected: [],
    },
    {
      name: 'compares params by value, not by key order',
      existing: [stored(60, { params: { source: 'open_meteo', reason: 'source_failing' } })],
      desired: [planned(60, { params: { reason: 'source_failing', source: 'open_meteo' } })],
      expected: [],
    },
    {
      name: 'reschedules a pending notification whose time changed',
      existing: [stored(60)],
      desired: [planned(60, { scheduledFor: new Date(moved.getTime() - 60 * 60_000) })],
      expected: [
        {
          kind: 'reschedule',
          id: 'id-60',
          notification: planned(60, { scheduledFor: new Date(moved.getTime() - 60 * 60_000) }),
        },
      ],
    },
    {
      name: 'reschedules a pending notification whose expiry changed',
      existing: [stored(60)],
      desired: [planned(60, { expiresAt: null })],
      expected: [
        { kind: 'reschedule', id: 'id-60', notification: planned(60, { expiresAt: null }) },
      ],
    },
    {
      name: 'reschedules a pending notification whose params changed',
      existing: [stored(60, { params: { minutesBefore: 15 } })],
      desired: [planned(60)],
      expected: [{ kind: 'reschedule', id: 'id-60', notification: planned(60) }],
    },
    {
      name: 'reschedules a pending notification whose sport event changed',
      existing: [stored(60, { sportEventId: 'event-0' })],
      desired: [planned(60)],
      expected: [{ kind: 'reschedule', id: 'id-60', notification: planned(60) }],
    },
    {
      name: 'cancels a pending notification that is no longer desired',
      existing: [stored(60), stored(15)],
      desired: [planned(60)],
      expected: [{ kind: 'cancel', id: 'id-15' }],
    },
    {
      name: 'cancels everything when nothing is desired',
      existing: [stored(60), stored(15)],
      desired: [],
      expected: [
        { kind: 'cancel', id: 'id-60' },
        { kind: 'cancel', id: 'id-15' },
      ],
    },
    {
      name: 'revives a cancelled notification that is desired again',
      existing: [stored(60, { status: 'cancelled' })],
      desired: [planned(60)],
      expected: [{ kind: 'revive', id: 'id-60', notification: planned(60) }],
    },
    {
      name: 'keeps a cancelled notification cancelled when it is still not desired',
      existing: [stored(60, { status: 'cancelled' })],
      desired: [],
      expected: [],
    },
    ...(['sending', 'sent', 'failed', 'expired'] as const).flatMap((status) => [
      {
        name: `never touches a ${status} notification that moved`,
        existing: [stored(60, { status })],
        desired: [planned(60, { scheduledFor: moved })],
        expected: [],
      },
      {
        name: `never cancels a ${status} notification`,
        existing: [stored(60, { status })],
        desired: [],
        expected: [],
      },
    ]),
    {
      name: 'does not insert a notification that has already expired',
      existing: [],
      desired: [planned(60, { expiresAt: new Date(now.getTime() - 1) })],
      expected: [],
    },
    {
      name: 'treats an expiry exactly at now as expired',
      existing: [],
      desired: [planned(60, { expiresAt: now })],
      expected: [],
    },
    {
      name: 'cancels a pending notification whose new expiry has passed',
      existing: [stored(60)],
      desired: [planned(60, { expiresAt: now })],
      expected: [{ kind: 'cancel', id: 'id-60' }],
    },
    {
      name: 'does not revive a cancelled notification whose new expiry has passed',
      existing: [stored(60, { status: 'cancelled' })],
      desired: [planned(60, { expiresAt: now })],
      expected: [],
    },
    {
      name: 'inserts a due notification that has not expired yet',
      existing: [],
      desired: [planned(60, { scheduledFor: new Date(now.getTime() - 60_000) })],
      expected: [
        {
          kind: 'insert',
          notification: planned(60, { scheduledFor: new Date(now.getTime() - 60_000) }),
        },
      ],
    },
  ];

  it.each(cases)('$name', ({ existing, desired, expected }) => {
    expect(planChanges({ existing, desired, now })).toEqual(expected);
  });
});
