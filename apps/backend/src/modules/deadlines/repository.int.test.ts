import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { deadline, subject } from '../../db/schema/index.ts';
import { createDeadlineRepository, type DeadlineValues } from './repository.ts';

const database = await createTestDatabase();
const { db } = database;
const repository = createDeadlineRepository(db);

afterAll(async () => {
  await database.drop();
});

beforeEach(async () => {
  await db.delete(deadline);
  await db.delete(subject);
});

const now = new Date('2026-12-14T10:00:00Z');
const later = new Date('2026-12-15T09:30:00Z');
const dayMs = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(now.getTime() + days * dayMs);

const values = (overrides: Partial<DeadlineValues> = {}): DeadlineValues => ({
  title: 'Project handover',
  subjectId: null,
  dueAt: daysFromNow(4),
  priority: 'medium',
  notes: '',
  reminderOffsetsDays: null,
  ...overrides,
});

const insertSubject = async (code: string) => {
  const [row] = await db
    .insert(subject)
    .values({ code, name: `Subject ${code}`, color: '#1a2b3c' })
    .returning();
  if (row === undefined) throw new Error('Insert returned no subject');
  return row;
};

const create = async (overrides: Partial<DeadlineValues> = {}) => {
  const result = await repository.create({ values: values(overrides), now });
  if (result.outcome !== 'created') throw new Error(`Deadline not created: ${result.outcome}`);
  return result.deadline;
};

const createDone = async (title: string, completedAt: Date, subjectId: string | null = null) => {
  const { id } = await create({ title, subjectId });
  await repository.update({ id, changes: { status: 'done' }, now: completedAt });
};

const titles = (rows: readonly { readonly title: string }[]) => rows.map(({ title }) => title);

describe('create', () => {
  it('stores an open deadline', async () => {
    const { id: subjectId } = await insertSubject('PRPR');
    const input = values({
      subjectId,
      priority: 'high',
      notes: 'Two files',
      reminderOffsetsDays: [7, 1],
    });

    const result = await repository.create({ values: input, now });

    expect(result).toMatchObject({
      outcome: 'created',
      deadline: { ...input, status: 'open', completedAt: null, createdAt: now, updatedAt: now },
    });
  });

  it('keeps "no reminders" apart from "settings default"', async () => {
    expect((await create({ reminderOffsetsDays: [] })).reminderOffsetsDays).toEqual([]);
    expect((await create({ reminderOffsetsDays: null })).reminderOffsetsDays).toBeNull();
  });

  it('reports an unknown subject and stores nothing', async () => {
    const result = await repository.create({ values: values({ subjectId: randomUUID() }), now });

    expect(result).toEqual({ outcome: 'unknown-subject' });
    expect(await db.select().from(deadline)).toEqual([]);
  });

  it('does not hide other constraint violations', async () => {
    await expectViolation(
      repository.create({ values: values({ title: '' }), now }),
      'deadline_title_check',
    );
  });

  it('joins a transaction of the caller', async () => {
    const rollback = new Error('Roll back');

    await expect(
      db.transaction(async (transaction) => {
        await createDeadlineRepository(transaction).create({ values: values(), now });
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect(await db.select().from(deadline)).toEqual([]);
  });
});

describe('get', () => {
  it('returns the deadline with this id', async () => {
    const created = await create();
    await create({ title: 'Another one' });

    expect(await repository.get(created.id)).toEqual(created);
  });

  it('returns undefined for a missing id', async () => {
    expect(await repository.get(randomUUID())).toBeUndefined();
  });
});

describe('list', () => {
  it('returns open deadlines by due time, overdue ones first', async () => {
    await create({ title: 'Next week', dueAt: daysFromNow(7) });
    await create({ title: 'Overdue', dueAt: daysFromNow(-90) });
    await create({ title: 'Tomorrow', dueAt: daysFromNow(1) });
    await createDone('Finished', now);

    expect(titles(await repository.list({ status: 'open', now }))).toEqual([
      'Overdue',
      'Tomorrow',
      'Next week',
    ]);
  });

  it('returns deadlines completed in the last 60 days, newest first', async () => {
    const windowStart = daysFromNow(-60);
    await createDone('Just outside', new Date(windowStart.getTime() - 1));
    await createDone('Just inside', windowStart);
    await createDone('Today', now);
    await createDone('Last week', daysFromNow(-7));
    await create({ title: 'Still open' });

    expect(titles(await repository.list({ status: 'done', now }))).toEqual([
      'Today',
      'Last week',
      'Just inside',
    ]);
  });

  it('filters both views by subject', async () => {
    const { id: subjectId } = await insertSubject('PRPR');
    const { id: otherSubjectId } = await insertSubject('MAT');
    await create({ title: 'Open, wanted', subjectId });
    await create({ title: 'Open, other', subjectId: otherSubjectId });
    await create({ title: 'Open, none' });
    await createDone('Done, wanted', now, subjectId);
    await createDone('Done, other', now, otherSubjectId);

    expect(titles(await repository.list({ status: 'open', subjectId, now }))).toEqual([
      'Open, wanted',
    ]);
    expect(titles(await repository.list({ status: 'done', subjectId, now }))).toEqual([
      'Done, wanted',
    ]);
  });
});

describe('update', () => {
  it('changes only the given members and sets updated_at', async () => {
    const { id: subjectId } = await insertSubject('PRPR');
    const created = await create({ subjectId, notes: 'Two files', reminderOffsetsDays: [3] });

    const result = await repository.update({
      id: created.id,
      changes: { title: 'Essay', subjectId: null },
      now: later,
    });

    expect(result).toEqual({
      outcome: 'updated',
      deadline: { ...created, title: 'Essay', subjectId: null, updatedAt: later },
    });
  });

  it('sets completed_at when done and clears it when reopened', async () => {
    const { id } = await create();

    expect(await repository.update({ id, changes: { status: 'done' }, now: later })).toMatchObject({
      deadline: { status: 'done', completedAt: later },
    });
    expect(await repository.update({ id, changes: { status: 'open' }, now: later })).toMatchObject({
      deadline: { status: 'open', completedAt: null },
    });
  });

  it.each([
    ['marked done again', { status: 'done' }],
    ['edited', { title: 'Essay' }],
  ] as const)('keeps the completion time of a done deadline that is %s', async (_case, changes) => {
    const { id } = await create();
    await repository.update({ id, changes: { status: 'done' }, now });

    expect(await repository.update({ id, changes, now: later })).toMatchObject({
      deadline: { status: 'done', completedAt: now, updatedAt: later },
    });
  });

  it('reports an unknown subject and changes nothing', async () => {
    const created = await create();

    const result = await repository.update({
      id: created.id,
      changes: { title: 'Essay', subjectId: randomUUID() },
      now: later,
    });

    expect(result).toEqual({ outcome: 'unknown-subject' });
    expect(await repository.get(created.id)).toEqual(created);
  });

  it('reports a missing id', async () => {
    const result = await repository.update({
      id: randomUUID(),
      changes: { title: 'Essay' },
      now: later,
    });

    expect(result).toEqual({ outcome: 'not-found' });
  });
});

describe('remove', () => {
  it('deletes only the deadline with this id', async () => {
    const { id } = await create();
    const kept = await create({ title: 'Kept' });

    expect(await repository.remove(id)).toBe(true);
    expect(await repository.list({ status: 'open', now })).toEqual([kept]);
  });

  it('returns false for a missing id', async () => {
    expect(await repository.remove(randomUUID())).toBe(false);
  });
});
