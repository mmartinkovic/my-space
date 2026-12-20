import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { deadline, inboxItem } from '../../db/schema/index.ts';
import type { DeadlineValues } from '../deadlines/repository.ts';
import { createInboxRepository } from './repository.ts';

const database = await createTestDatabase();
const { db } = database;
const repository = createInboxRepository(db);

afterAll(async () => {
  await database.drop();
});

beforeEach(async () => {
  await db.delete(inboxItem);
  await db.delete(deadline);
});

const now = new Date('2026-12-20T10:00:00Z');
const dayMs = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(now.getTime() + days * dayMs);

const deadlineValues = (overrides: Partial<DeadlineValues> = {}): DeadlineValues => ({
  title: 'Project handover',
  subjectId: null,
  dueAt: daysFromNow(4),
  priority: 'medium',
  notes: 'Project handover, two files',
  reminderOffsetsDays: null,
  ...overrides,
});

const capture = (body: string, createdAt: Date = now) =>
  repository.create({ body, source: 'app', now: createdAt });

const captureArchived = async (body: string, triagedAt: Date) => {
  const { id } = await capture(body, daysFromNow(-200));
  await repository.archive({ id, now: triagedAt });
  return id;
};

const bodies = (rows: readonly { readonly body: string }[]) => rows.map(({ body }) => body);

const storedItems = () => db.select().from(inboxItem);
const storedDeadlines = () => db.select().from(deadline);

describe('create', () => {
  it.each(['app', 'telegram'] as const)('stores an open item captured in %s', async (source) => {
    const item = await repository.create({ body: 'Buy a network cable', source, now });

    expect(item).toMatchObject({
      body: 'Buy a network cable',
      url: null,
      source,
      status: 'open',
      convertedDeadlineId: null,
      triagedAt: null,
      createdAt: now,
    });
    expect(await storedItems()).toEqual([item]);
  });

  it('stores the first link of the body in a form the table accepts', async () => {
    const item = await capture('Read HTTPS://Example.com/a, then http://example.com/b.');

    expect(item.url).toBe('https://Example.com/a');
  });

  it('joins a transaction of the caller', async () => {
    const rollback = new Error('Roll back');

    await expect(
      db.transaction(async (transaction) => {
        await createInboxRepository(transaction).create({ body: 'Note', source: 'telegram', now });
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect(await storedItems()).toEqual([]);
  });
});

describe('list', () => {
  it('returns open items, the latest captured first', async () => {
    await capture('Yesterday', daysFromNow(-1));
    await capture('Today', now);
    await capture('Long ago', daysFromNow(-400));
    await captureArchived('Archived', now);

    expect(bodies(await repository.list({ view: 'open', now }))).toEqual([
      'Today',
      'Yesterday',
      'Long ago',
    ]);
  });

  it('returns items triaged in the last 90 days, the latest triaged first', async () => {
    const windowStart = daysFromNow(-90);
    await captureArchived('Just outside', new Date(windowStart.getTime() - 1));
    await captureArchived('Just inside', windowStart);
    await captureArchived('Archived today', now);
    const { id } = await capture('Converted last week', daysFromNow(-200));
    await repository.convertToDeadline({ id, values: deadlineValues(), now: daysFromNow(-7) });
    await capture('Still open');

    expect(bodies(await repository.list({ view: 'history', now }))).toEqual([
      'Archived today',
      'Converted last week',
      'Just inside',
    ]);
  });
});

describe('archive', () => {
  it('archives only the item with this id', async () => {
    const item = await capture('Old idea', daysFromNow(-1));
    const kept = await capture('Kept');

    expect(await repository.archive({ id: item.id, now })).toEqual({
      outcome: 'archived',
      item: { ...item, status: 'archived', triagedAt: now },
    });
    expect(await repository.list({ view: 'open', now })).toEqual([kept]);
  });

  it('refuses an item that is no longer open and keeps its triage time', async () => {
    const id = await captureArchived('Old idea', daysFromNow(-1));

    expect(await repository.archive({ id, now })).toEqual({ outcome: 'not-open' });
    expect(await storedItems()).toMatchObject([{ id, triagedAt: daysFromNow(-1) }]);
  });

  it('reports a missing id', async () => {
    expect(await repository.archive({ id: randomUUID(), now })).toEqual({ outcome: 'not-found' });
  });
});

describe('convertToDeadline', () => {
  it('creates the deadline and links the item to it', async () => {
    const item = await capture('Project handover, two files', daysFromNow(-1));
    const values = deadlineValues({ priority: 'high', reminderOffsetsDays: [7, 1] });

    const result = await repository.convertToDeadline({ id: item.id, values, now });

    const [createdDeadline] = await storedDeadlines();
    expect(createdDeadline).toMatchObject({ ...values, status: 'open', createdAt: now });
    expect(result).toEqual({
      outcome: 'converted',
      item: {
        ...item,
        status: 'converted',
        convertedDeadlineId: createdDeadline?.id,
        triagedAt: now,
      },
      deadline: createdDeadline,
    });
  });

  it('leaves the item open when the subject does not exist', async () => {
    const item = await capture('Project handover');

    const result = await repository.convertToDeadline({
      id: item.id,
      values: deadlineValues({ subjectId: randomUUID() }),
      now,
    });

    expect(result).toEqual({ outcome: 'unknown-subject' });
    expect(await storedItems()).toEqual([item]);
    expect(await storedDeadlines()).toEqual([]);
  });

  it('leaves the item open and rethrows when the deadline breaks another constraint', async () => {
    const item = await capture('Project handover');

    await expectViolation(
      repository.convertToDeadline({ id: item.id, values: deadlineValues({ title: '' }), now }),
      'deadline_title_check',
    );

    expect(await storedItems()).toEqual([item]);
    expect(await storedDeadlines()).toEqual([]);
  });

  it('keeps a transaction of the caller usable after an unknown subject', async () => {
    const item = await capture('Project handover');

    await db.transaction(async (transaction) => {
      const inbox = createInboxRepository(transaction);
      const values = deadlineValues({ subjectId: randomUUID() });
      expect(await inbox.convertToDeadline({ id: item.id, values, now })).toEqual({
        outcome: 'unknown-subject',
      });
      await inbox.archive({ id: item.id, now });
    });

    expect(await storedItems()).toMatchObject([{ id: item.id, status: 'archived' }]);
  });

  it('creates one deadline from two parallel conversions', async () => {
    const { id } = await capture('Project handover');
    const convert = () => repository.convertToDeadline({ id, values: deadlineValues(), now });

    const results = await Promise.all([convert(), convert()]);

    expect(results.map(({ outcome }) => outcome).sort()).toEqual(['converted', 'not-open']);
    expect(await storedDeadlines()).toHaveLength(1);
  });

  it('refuses an archived item', async () => {
    const id = await captureArchived('Old idea', daysFromNow(-1));

    expect(await repository.convertToDeadline({ id, values: deadlineValues(), now })).toEqual({
      outcome: 'not-open',
    });
    expect(await storedDeadlines()).toEqual([]);
  });

  it('reports a missing id', async () => {
    const result = await repository.convertToDeadline({
      id: randomUUID(),
      values: deadlineValues(),
      now,
    });

    expect(result).toEqual({ outcome: 'not-found' });
    expect(await storedDeadlines()).toEqual([]);
  });
});

describe('remove', () => {
  it('deletes only the item with this id', async () => {
    const { id } = await capture('Delete me');
    const kept = await capture('Kept');

    expect(await repository.remove(id)).toBe(true);
    expect(await storedItems()).toEqual([kept]);
  });

  it('keeps the deadline made from a deleted item', async () => {
    const { id } = await capture('Project handover');
    await repository.convertToDeadline({ id, values: deadlineValues(), now });

    expect(await repository.remove(id)).toBe(true);
    expect(await storedDeadlines()).toHaveLength(1);
  });

  it('returns false for a missing id', async () => {
    expect(await repository.remove(randomUUID())).toBe(false);
  });
});
