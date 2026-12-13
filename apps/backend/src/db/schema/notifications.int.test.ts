import { channels, notificationTypes } from '@projectu/core-schemas';
import { asc, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import {
  eventReminderRule,
  notification,
  notificationDelivery,
  notificationPreference,
} from './notifications.ts';
import { deadline } from './school.ts';
import { competition, sportEvent } from './sports.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

type NewNotification = typeof notification.$inferInsert;
type NewDelivery = typeof notificationDelivery.$inferInsert;
type NewReminderRule = typeof eventReminderRule.$inferInsert;

let keyCounter = 0;
/** A distinct dedupe key per insert, so only the constraint under test can fail. */
const uniqueDedupeKey = () => {
  keyCounter += 1;
  return `brief:test-${String(keyCounter)}`;
};

const HOUR_MS = 60 * 60 * 1000;

const newNotification = (overrides: Partial<NewNotification> = {}): NewNotification => ({
  type: 'morning_brief',
  dedupeKey: uniqueDedupeKey(),
  scheduledFor: new Date(Date.now() + HOUR_MS),
  params: { localDate: '2026-12-10' },
  ...overrides,
});

const insertNotification = async (overrides: Partial<NewNotification> = {}) => {
  const [row] = await db.insert(notification).values(newNotification(overrides)).returning();
  if (row === undefined) throw new Error('Insert returned no notification');
  return row;
};

const insertSportEvent = async () => {
  const [premierLeague] = await db.select().from(competition).where(eq(competition.code, 'PL'));
  if (premierLeague === undefined) throw new Error('The PL competition is not seeded');
  const startsAt = new Date(Date.now() + 2 * HOUR_MS);
  const [row] = await db
    .insert(sportEvent)
    .values({
      kind: 'football_match',
      sport: 'football',
      competitionId: premierLeague.id,
      provider: 'football_data',
      externalId: uniqueDedupeKey(),
      startsAt,
      endsAt: new Date(startsAt.getTime() + 2 * HOUR_MS),
      status: 'scheduled',
      isFollowed: true,
    })
    .returning();
  if (row === undefined) throw new Error('Insert returned no sport event');
  return row;
};

const insertDeadline = async () => {
  const [row] = await db
    .insert(deadline)
    .values({ title: 'Project handover', dueAt: new Date(Date.now() + 24 * HOUR_MS) })
    .returning();
  if (row === undefined) throw new Error('Insert returned no deadline');
  return row;
};

describe('notification_preference', () => {
  it('is seeded with the default routing for every type and channel', async () => {
    const rows = await db.select().from(notificationPreference);
    const enabled = new Map(rows.map((row) => [`${row.type}/${row.channel}`, row.enabled]));

    expect(rows).toHaveLength(notificationTypes.length * channels.length);
    expect(Object.fromEntries(enabled)).toEqual({
      'morning_brief/web_push': true,
      'morning_brief/telegram': true,
      'deadline_reminder/web_push': true,
      'deadline_reminder/telegram': true,
      'football_kickoff/web_push': true,
      'football_kickoff/telegram': false,
      'football_result/web_push': false,
      'football_result/telegram': true,
      'f1_session_start/web_push': true,
      'f1_session_start/telegram': false,
      'f1_result/web_push': false,
      'f1_result/telegram': true,
      'budget_limit/web_push': true,
      'budget_limit/telegram': true,
      'system/web_push': false,
      'system/telegram': true,
    });
  });

  it('keeps one row per type and channel', async () => {
    await expectViolation(
      db
        .insert(notificationPreference)
        .values({ type: 'system', channel: 'telegram', enabled: false }),
      'notification_preference_pkey',
    );
  });
});

describe('event_reminder_rule', () => {
  it('is seeded with the default lead times', async () => {
    const rows = await db
      .select({
        sport: eventReminderRule.sport,
        f1SessionType: eventReminderRule.f1SessionType,
        minutesBefore: eventReminderRule.minutesBefore,
      })
      .from(eventReminderRule)
      .orderBy(
        asc(eventReminderRule.sport),
        asc(eventReminderRule.f1SessionType),
        asc(eventReminderRule.minutesBefore),
      );

    expect(rows).toEqual([
      { sport: 'football', f1SessionType: null, minutesBefore: 60 },
      { sport: 'f1', f1SessionType: 'sprint_qualifying', minutesBefore: 30 },
      { sport: 'f1', f1SessionType: 'sprint', minutesBefore: 30 },
      { sport: 'f1', f1SessionType: 'qualifying', minutesBefore: 30 },
      { sport: 'f1', f1SessionType: 'race', minutesBefore: 30 },
      { sport: 'f1', f1SessionType: 'race', minutesBefore: 120 },
    ]);
  });

  it.each<[string, NewReminderRule]>([
    ['a second football rule with the same lead time', { sport: 'football', minutesBefore: 60 }],
    [
      'a second F1 rule for the same session and lead time',
      { sport: 'f1', f1SessionType: 'race', minutesBefore: 120 },
    ],
  ])('rejects %s', async (_case, values) => {
    await expectViolation(
      db.insert(eventReminderRule).values(values),
      'event_reminder_rule_unique',
    );
  });

  it.each<[string, NewReminderRule, string]>([
    ['an F1 rule without a session type', { sport: 'f1', minutesBefore: 45 }, 'session_type_check'],
    [
      'a football rule with a session type',
      { sport: 'football', f1SessionType: 'race', minutesBefore: 45 },
      'session_type_check',
    ],
    ['a lead time under 5 minutes', { sport: 'football', minutesBefore: 4 }, 'minutes_check'],
    ['a lead time over a day', { sport: 'football', minutesBefore: 1441 }, 'minutes_check'],
  ])('rejects %s', async (_case, values, constraint) => {
    await expectViolation(
      db.insert(eventReminderRule).values(values),
      `event_reminder_rule_${constraint}`,
    );
  });

  it('accepts another lead time for the same session type', async () => {
    const values: NewReminderRule = { sport: 'f1', f1SessionType: 'fp1', minutesBefore: 1440 };
    const [row] = await db.insert(eventReminderRule).values(values).returning();

    expect(row).toMatchObject(values);
  });
});

describe('notification', () => {
  it('starts pending, without attempts', async () => {
    const values = newNotification();
    const row = await insertNotification(values);

    expect(row).toMatchObject({
      ...values,
      status: 'pending',
      expiresAt: null,
      attempts: 0,
      lastError: null,
      sentAt: null,
    });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('keeps one notification per dedupe key', async () => {
    const dedupeKey = uniqueDedupeKey();
    await insertNotification({ dedupeKey });

    await expectViolation(
      db.insert(notification).values(newNotification({ dedupeKey })),
      'notification_dedupe_key_unique',
    );
  });

  it.each<[string, Partial<NewNotification>, string]>([
    ['an expiry in the past', { expiresAt: new Date(Date.now() - HOUR_MS) }, 'expires_at_check'],
    ['params that are not an object', { params: [1, 2] }, 'params_check'],
    ['negative attempts', { attempts: -1 }, 'attempts_check'],
    ['more than 10 attempts', { attempts: 11 }, 'attempts_check'],
    ['a sent notification without sent_at', { status: 'sent' }, 'sent_at_check'],
    ['sent_at on a pending notification', { sentAt: new Date() }, 'sent_at_check'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    await expectViolation(
      db.insert(notification).values(newNotification(overrides)),
      `notification_${constraint}`,
    );
  });

  it('accepts a sent notification with sent_at and a future expiry', async () => {
    const values = newNotification({
      status: 'sent',
      sentAt: new Date(),
      expiresAt: new Date(Date.now() + 2 * HOUR_MS),
      attempts: 10,
    });
    const row = await insertNotification(values);

    expect(row).toMatchObject(values);
  });
});

describe('notification sport event reference', () => {
  it.each<[string, Partial<NewNotification>]>([
    ['a kickoff reminder', { type: 'football_kickoff', params: { minutesBefore: 60 } }],
    ['a football result', { type: 'football_result', params: {} }],
    ['an F1 session reminder', { type: 'f1_session_start', params: { minutesBefore: 30 } }],
    ['an F1 result', { type: 'f1_result', params: {} }],
  ])('rejects %s without a sport event', async (_case, overrides) => {
    await expectViolation(
      db.insert(notification).values(newNotification(overrides)),
      'notification_sport_event_check',
    );
  });

  it('accepts a kickoff reminder for an event and deletes it with the event', async () => {
    const event = await insertSportEvent();
    const row = await insertNotification({
      type: 'football_kickoff',
      params: { minutesBefore: 60 },
      sportEventId: event.id,
    });

    expect(row.sportEventId).toBe(event.id);

    await db.delete(sportEvent).where(eq(sportEvent.id, event.id));
    const remaining = await db.select().from(notification).where(eq(notification.id, row.id));
    expect(remaining).toEqual([]);
  });

  it('leaves the reference empty on other types', async () => {
    const row = await insertNotification();

    expect(row.sportEventId).toBeNull();
  });
});

describe('notification deadline reference', () => {
  const reminder = { type: 'deadline_reminder', params: { offsetDays: 3 } } as const;

  it('rejects a deadline reminder without a deadline', async () => {
    await expectViolation(
      db.insert(notification).values(newNotification(reminder)),
      'notification_deadline_check',
    );
  });

  it('accepts a deadline reminder and deletes it with the deadline', async () => {
    const { id: deadlineId } = await insertDeadline();
    const { id: otherDeadlineId } = await insertDeadline();
    const row = await insertNotification({ ...reminder, deadlineId });
    const otherRow = await insertNotification({ ...reminder, deadlineId: otherDeadlineId });

    expect(row.deadlineId).toBe(deadlineId);

    await db.delete(deadline).where(eq(deadline.id, deadlineId));
    const remaining = await db
      .select({ id: notification.id })
      .from(notification)
      .where(eq(notification.type, 'deadline_reminder'));
    expect(remaining).toEqual([{ id: otherRow.id }]);
  });

  it('rejects a notification that references a deadline and a sport event', async () => {
    const { id: deadlineId } = await insertDeadline();
    const { id: sportEventId } = await insertSportEvent();

    await expectViolation(
      db.insert(notification).values(newNotification({ ...reminder, deadlineId, sportEventId })),
      'notification_reference_check',
    );
  });

  it('leaves the reference empty on other types', async () => {
    const row = await insertNotification();

    expect(row.deadlineId).toBeNull();
  });
});

describe('notification_delivery', () => {
  const delivery = (notificationId: string, overrides: Partial<NewDelivery> = {}): NewDelivery => ({
    notificationId,
    channel: 'web_push',
    status: 'sent',
    ...overrides,
  });

  it('records one delivery per channel of a notification', async () => {
    const { id } = await insertNotification();
    const [pushRow] = await db.insert(notificationDelivery).values(delivery(id)).returning();
    await db
      .insert(notificationDelivery)
      .values(delivery(id, { channel: 'telegram', providerMessageId: '42' }));

    expect(pushRow).toMatchObject({ providerMessageId: null, error: null });
    expect(pushRow?.attemptedAt).toBeInstanceOf(Date);
    await expectViolation(
      db.insert(notificationDelivery).values(delivery(id, { status: 'failed', error: 'retry' })),
      'notification_delivery_channel_unique',
    );
  });

  it.each<[string, Partial<NewDelivery>]>([
    ['a failed delivery without an error', { status: 'failed' }],
    ['a sent delivery with an error', { error: 'HTTP 500' }],
  ])('rejects %s', async (_case, overrides) => {
    const { id } = await insertNotification();

    await expectViolation(
      db.insert(notificationDelivery).values(delivery(id, overrides)),
      'notification_delivery_error_check',
    );
  });

  it('is deleted with its notification', async () => {
    const { id } = await insertNotification();
    await db.insert(notificationDelivery).values(delivery(id));

    await db.delete(notification).where(eq(notification.id, id));

    const remaining = await db
      .select()
      .from(notificationDelivery)
      .where(eq(notificationDelivery.notificationId, id));
    expect(remaining).toEqual([]);
  });
});
