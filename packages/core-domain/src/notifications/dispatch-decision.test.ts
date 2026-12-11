import type { NotificationParams } from '@projectu/core-schemas';
import { describe, expect, it } from 'vitest';
import { decideDispatch, isQuietHoursExempt } from './dispatch-decision.ts';
import type { DispatchDecisionQuery } from './dispatch-decision.ts';

const zone = 'Europe/Bratislava';

const deadlineReminder: NotificationParams = {
  type: 'deadline_reminder',
  params: { offsetDays: 1 },
};

const morningBrief: NotificationParams = {
  type: 'morning_brief',
  params: { localDate: '2026-12-15' },
};

const securityEvent: NotificationParams = {
  type: 'system',
  params: { reason: 'security_event', authEvent: 'login_failed' },
};

const backupFailed: NotificationParams = { type: 'system', params: { reason: 'backup_failed' } };

const sourceFailing: NotificationParams = {
  type: 'system',
  params: { reason: 'source_failing', source: 'football_data' },
};

const deferredTypes: Array<[string, NotificationParams]> = [
  ['deadline_reminder', deadlineReminder],
  ['football_kickoff', { type: 'football_kickoff', params: { minutesBefore: 60 } }],
  ['football_result', { type: 'football_result', params: {} }],
  ['f1_session_start', { type: 'f1_session_start', params: { minutesBefore: 30 } }],
  ['f1_result', { type: 'f1_result', params: {} }],
  ['budget_limit', { type: 'budget_limit', params: { thresholdPercent: 80, month: '2026-12' } }],
  ['system: backup_failed', backupFailed],
  ['system: source_failing', sourceFailing],
];

type Case = {
  now: string;
  expiresAt?: string | null;
  notification?: NotificationParams;
  window?: string;
  timeZone?: string;
};

/** `'22:00-07:00'` → quiet hours starting at 22:00 and ending at 07:00. */
const parseWindow = (window: string) => {
  const [start = '', end = ''] = window.split('-');
  return { start, end };
};

const toQuery = ({
  now,
  expiresAt = null,
  notification = deadlineReminder,
  window = '22:00-07:00',
  timeZone = zone,
}: Case): DispatchDecisionQuery => ({
  now: new Date(now),
  zone: timeZone,
  quietHours: parseWindow(window),
  notification: { ...notification, expiresAt: expiresAt === null ? null : new Date(expiresAt) },
});

/** The decision flattened to a string: `send`, `expire` or `defer until <ISO instant>`. */
const decide = (testCase: Case): string => {
  const decision = decideDispatch(toQuery(testCase));
  return decision.action === 'defer'
    ? `defer until ${decision.until.toISOString()}`
    : decision.action;
};

describe('decideDispatch', () => {
  // Bratislava is UTC+1 in December: quiet hours are 21:00Z–06:00Z.
  it.each<[string, Case, string]>([
    ['outside quiet hours, no expiry', { now: '2026-12-14T11:00:00.000Z' }, 'send'],
    [
      'outside quiet hours, expiry ahead',
      { now: '2026-12-14T11:00:00.000Z', expiresAt: '2026-12-14T11:00:00.001Z' },
      'send',
    ],
    [
      'outside quiet hours, expired exactly now',
      { now: '2026-12-14T11:00:00.000Z', expiresAt: '2026-12-14T11:00:00.000Z' },
      'expire',
    ],
    [
      'outside quiet hours, expired earlier (server was down)',
      { now: '2026-12-14T11:00:00.000Z', expiresAt: '2026-12-14T09:00:00.000Z' },
      'expire',
    ],
    ['just before quiet hours start', { now: '2026-12-14T20:59:59.999Z' }, 'send'],
    [
      'exactly at the start of quiet hours',
      { now: '2026-12-14T21:00:00.000Z' },
      'defer until 2026-12-15T06:00:00.000Z',
    ],
    [
      'due at 23:30, no expiry',
      { now: '2026-12-14T22:30:00.000Z' },
      'defer until 2026-12-15T06:00:00.000Z',
    ],
    [
      'due at 02:00, after midnight',
      { now: '2026-12-15T01:00:00.000Z' },
      'defer until 2026-12-15T06:00:00.000Z',
    ],
    ['exactly at the end of quiet hours', { now: '2026-12-15T06:00:00.000Z' }, 'send'],
  ])('decides by time and expiry (%s)', (_case, testCase, expected) => {
    expect(decide(testCase)).toBe(expected);
  });

  it.each<[string, string, string]>([
    ['expiry at 23:45, before the window ends', '2026-12-14T22:45:00.000Z', 'expire'],
    ['expiry exactly at the window end', '2026-12-15T06:00:00.000Z', 'expire'],
    [
      'expiry just after the window end',
      '2026-12-15T06:00:00.001Z',
      'defer until 2026-12-15T06:00:00.000Z',
    ],
    ['expiry next afternoon', '2026-12-15T14:00:00.000Z', 'defer until 2026-12-15T06:00:00.000Z'],
  ])('expires a notification deferred past its expiry (%s)', (_case, expiresAt, expected) => {
    expect(decide({ now: '2026-12-14T22:30:00.000Z', expiresAt })).toBe(expected);
  });

  it.each(deferredTypes)('defers %s inside quiet hours', (_type, notification) => {
    expect(decide({ now: '2026-12-14T22:30:00.000Z', notification })).toBe(
      'defer until 2026-12-15T06:00:00.000Z',
    );
  });

  it.each<[string, NotificationParams]>([
    ['morning_brief', morningBrief],
    ['system: security_event', securityEvent],
  ])('sends exempt %s inside quiet hours', (_type, notification) => {
    expect(decide({ now: '2026-12-14T22:30:00.000Z', notification })).toBe('send');
  });

  it.each<[string, NotificationParams]>([
    ['morning_brief', morningBrief],
    ['system: security_event', securityEvent],
  ])('still expires exempt %s once stale', (_type, notification) => {
    const now = '2026-12-14T22:30:00.000Z';
    expect(decide({ now, notification, expiresAt: '2026-12-14T22:00:00.000Z' })).toBe('expire');
  });

  it.each<[string, Case, string]>([
    [
      'spring 2027, after the jump',
      { now: '2027-03-28T01:30:00.000Z' },
      'defer until 2027-03-28T05:00:00.000Z',
    ],
    [
      'spring 2027, expiry between 07:00 summer and 07:00 winter time',
      { now: '2027-03-28T01:30:00.000Z', expiresAt: '2027-03-28T05:30:00.000Z' },
      'defer until 2027-03-28T05:00:00.000Z',
    ],
    [
      'spring 2027, expiry at 07:00 summer time',
      { now: '2027-03-28T01:30:00.000Z', expiresAt: '2027-03-28T05:00:00.000Z' },
      'expire',
    ],
    ['spring 2027, at the end in summer time', { now: '2027-03-28T05:00:00.000Z' }, 'send'],
    [
      'spring 2026, before the jump',
      { now: '2026-03-28T23:30:00.000Z' },
      'defer until 2026-03-29T05:00:00.000Z',
    ],
    [
      'autumn 2027, before the repeated hour',
      { now: '2027-10-30T22:00:00.000Z' },
      'defer until 2027-10-31T06:00:00.000Z',
    ],
    [
      'autumn 2027, expiry between 07:00 summer and 07:00 winter time',
      { now: '2027-10-30T22:00:00.000Z', expiresAt: '2027-10-31T05:30:00.000Z' },
      'expire',
    ],
    [
      'autumn 2027, during the repeated hour',
      { now: '2027-10-31T01:30:00.000Z' },
      'defer until 2027-10-31T06:00:00.000Z',
    ],
    [
      'autumn 2027, still quiet at 06:30 winter time',
      { now: '2027-10-31T05:30:00.000Z' },
      'defer until 2027-10-31T06:00:00.000Z',
    ],
    [
      'autumn 2026, after the repeated hour',
      { now: '2026-10-25T02:30:00.000Z' },
      'defer until 2026-10-25T06:00:00.000Z',
    ],
  ])('follows local time through a DST night (%s)', (_case, testCase, expected) => {
    expect(decide(testCase)).toBe(expected);
  });

  it('defers a window end skipped by DST to the end of the gap', () => {
    // 02:30 does not exist on 2027-03-28; the end moves forward to 03:30 CEST (ADR 0011).
    expect(decide({ now: '2027-03-27T23:30:00.000Z', window: '22:00-02:30' })).toBe(
      'defer until 2027-03-28T01:30:00.000Z',
    );
  });

  it('sends at night when quiet hours are off (equal start and end)', () => {
    expect(decide({ now: '2026-12-14T22:30:00.000Z', window: '22:00-22:00' })).toBe('send');
  });

  it('evaluates quiet hours in the given zone', () => {
    const now = '2026-12-14T22:30:00.000Z';

    expect(decide({ now, timeZone: 'Europe/Bratislava' })).toBe(
      'defer until 2026-12-15T06:00:00.000Z',
    );
    expect(decide({ now, timeZone: 'America/New_York' })).toBe('send');
  });

  it.each<[string, Case]>([
    ['now', { now: 'nope' }],
    ['expiresAt', { now: '2026-12-14T11:00:00.000Z', expiresAt: 'nope' }],
    ['zone', { now: '2026-12-14T22:30:00.000Z', timeZone: 'Europe/Nowhere' }],
    ['quiet-hours time', { now: '2026-12-14T22:30:00.000Z', window: '25:00-07:00' }],
  ])('rejects an invalid %s', (_case, testCase) => {
    expect(() => decide(testCase)).toThrow(RangeError);
  });
});

describe('isQuietHoursExempt', () => {
  it.each<[string, NotificationParams, boolean]>([
    ['morning_brief', morningBrief, true],
    ['system: security_event', securityEvent, true],
    ...deferredTypes.map(([type, notification]): [string, NotificationParams, boolean] => [
      type,
      notification,
      false,
    ]),
  ])('%s → %s', (_type, notification, exempt) => {
    expect(isQuietHoursExempt(notification)).toBe(exempt);
  });
});
