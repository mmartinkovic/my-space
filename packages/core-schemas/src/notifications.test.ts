import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  notificationListResponseSchema,
  notificationParamsSchema,
  notificationSettingsUpdateRequestSchema,
  notificationTypes,
  quietHoursSchema,
  reminderMinutesBeforeSchema,
  type NotificationParams,
  type NotificationSettingsUpdateRequest,
  type NotificationType,
} from './notifications.ts';

describe('notificationParamsSchema', () => {
  it('has exactly one variant per notification type', () => {
    expectTypeOf<NotificationParams['type']>().toEqualTypeOf<NotificationType>();
    const variantTypes = notificationParamsSchema.options.map((option) => option.shape.type.value);
    expect(variantTypes).toEqual([...notificationTypes]);
  });

  it.each<NotificationParams>([
    { type: 'morning_brief', params: { localDate: '2026-12-10' } },
    { type: 'deadline_reminder', params: { offsetDays: 1 } },
    { type: 'deadline_reminder', params: { offsetDays: 30 } },
    { type: 'football_kickoff', params: { minutesBefore: 60 } },
    { type: 'football_result', params: {} },
    { type: 'f1_session_start', params: { minutesBefore: 5 } },
    { type: 'f1_session_start', params: { minutesBefore: 1440 } },
    { type: 'f1_result', params: {} },
    { type: 'budget_limit', params: { thresholdPercent: 80, month: '2026-12' } },
    { type: 'budget_limit', params: { thresholdPercent: 100, month: '2027-01' } },
    { type: 'system', params: { reason: 'source_failing', source: 'football_data' } },
    { type: 'system', params: { reason: 'backup_failed' } },
    { type: 'system', params: { reason: 'security_event', authEvent: 'login_failed' } },
  ])('accepts $type with params $params', (value) => {
    expect(notificationParamsSchema.parse(value)).toEqual(value);
  });

  it.each<[string, unknown]>([
    ['an unknown type', { type: 'weather_alert', params: {} }],
    ['missing params', { type: 'football_result' }],
    ['params of another type', { type: 'football_kickoff', params: { offsetDays: 1 } }],
    ['an extra params key', { type: 'f1_result', params: { score: '2:1' } }],
    ['a non-ISO local date', { type: 'morning_brief', params: { localDate: '10.12.2026' } }],
    ['a deadline offset of 0 days', { type: 'deadline_reminder', params: { offsetDays: 0 } }],
    ['a fractional lead time', { type: 'football_kickoff', params: { minutesBefore: 59.5 } }],
    ['a lead time over a day', { type: 'f1_session_start', params: { minutesBefore: 1441 } }],
    [
      'a budget threshold other than 80 or 100',
      { type: 'budget_limit', params: { thresholdPercent: 90, month: '2026-12' } },
    ],
    ['month 13', { type: 'budget_limit', params: { thresholdPercent: 80, month: '2026-13' } }],
    ['an unknown system reason', { type: 'system', params: { reason: 'disk_full' } }],
    [
      'a failing source that is not tracked',
      { type: 'system', params: { reason: 'source_failing', source: 'github' } },
    ],
  ])('rejects %s', (_case, value) => {
    expect(notificationParamsSchema.safeParse(value).success).toBe(false);
  });
});

describe('reminderMinutesBeforeSchema', () => {
  it.each([5, 30, 120, 1440])('accepts %d', (value) => {
    expect(reminderMinutesBeforeSchema.safeParse(value).success).toBe(true);
  });

  it.each([4, 1441, 0, -60, 12.5])('rejects %d', (value) => {
    expect(reminderMinutesBeforeSchema.safeParse(value).success).toBe(false);
  });
});

describe('quietHoursSchema', () => {
  it.each([
    ['within a day', { start: '13:00', end: '14:30' }],
    ['across midnight', { start: '22:00', end: '07:00' }],
    ['equal start and end', { start: '00:00', end: '00:00' }],
    ['the last minute of a day', { start: '23:59', end: '00:00' }],
  ])('accepts %s', (_case, value) => {
    expect(quietHoursSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a one-digit hour', { start: '7:00', end: '08:00' }],
    ['seconds', { start: '22:00:00', end: '07:00' }],
    ['hour 24', { start: '24:00', end: '07:00' }],
    ['minute 60', { start: '22:60', end: '07:00' }],
    ['a time with a zone', { start: '22:00Z', end: '07:00' }],
    ['an empty time', { start: '', end: '07:00' }],
    ['a missing end', { start: '22:00' }],
  ])('rejects %s', (_case, value) => {
    expect(quietHoursSchema.safeParse(value).success).toBe(false);
  });
});

describe('notificationSettingsUpdateRequestSchema', () => {
  const quietHours = { start: '23:00', end: '06:00' };
  const briefPush = { type: 'morning_brief', channel: 'web_push', enabled: false } as const;

  it.each<[string, NotificationSettingsUpdateRequest]>([
    ['quiet hours alone', { quietHours }],
    ['one pair alone', { preferences: [briefPush] }],
    [
      'both channels of a type',
      { preferences: [briefPush, { ...briefPush, channel: 'telegram' }] },
    ],
    ['quiet hours with a pair', { quietHours, preferences: [briefPush] }],
  ])('accepts %s', (_case, value) => {
    expect(notificationSettingsUpdateRequestSchema.parse(value)).toEqual(value);
  });

  it.each<[string, unknown]>([
    ['an empty body', {}],
    ['a body without a known member', { locale: 'en' }],
    ['an empty list of pairs', { preferences: [] }],
    ['the same pair twice', { preferences: [briefPush, { ...briefPush, enabled: true }] }],
    ['an unknown type', { preferences: [{ ...briefPush, type: 'weather_alert' }] }],
    ['an unknown channel', { preferences: [{ ...briefPush, channel: 'email' }] }],
    ['a pair without a state', { preferences: [{ type: 'system', channel: 'telegram' }] }],
    ['only one of the two times', { quietHours: { start: '22:00' } }],
    ['bad quiet hours next to a valid pair', { quietHours: null, preferences: [briefPush] }],
  ])('rejects %s', (_case, value) => {
    expect(notificationSettingsUpdateRequestSchema.safeParse(value).success).toBe(false);
  });
});

describe('notificationListResponseSchema', () => {
  const item = {
    id: '0192f3a4-5b6c-7d8e-9f01-23456789abcd',
    type: 'football_result',
    status: 'sent',
    scheduledFor: '2026-12-14T18:00:00.000Z',
    expiresAt: null,
    sentAt: '2026-12-14T18:00:02.000Z',
    lastError: null,
    deliveries: [
      { channel: 'telegram', status: 'sent', error: null, attemptedAt: '2026-12-14T18:00:01.000Z' },
    ],
  };

  it('accepts both lists, empty or not', () => {
    const response = { upcoming: [], recent: [item] };
    expect(notificationListResponseSchema.parse(response)).toEqual(response);
  });

  it('drops everything that could say what the notification is about', () => {
    const detailed = {
      ...item,
      dedupeKey: 'football:result:m1',
      sportEventId: '0192f3a4-5b6c-7d8e-9f01-23456789abce',
      params: { score: '2:1' },
    };
    expect(notificationListResponseSchema.parse({ upcoming: [], recent: [detailed] })).toEqual({
      upcoming: [],
      recent: [item],
    });
  });

  it.each<[string, object]>([
    ['an unknown status', { status: 'read' }],
    ['an id that is not a UUID', { id: '1' }],
    ['a time without a zone', { scheduledFor: '2026-12-14T18:00:00' }],
    ['missing deliveries', { deliveries: undefined }],
  ])('rejects %s', (_case, change) => {
    const response = { upcoming: [{ ...item, ...change }], recent: [] };
    expect(notificationListResponseSchema.safeParse(response).success).toBe(false);
  });
});
