import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { deadline, subject } from './school.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

type NewSubject = typeof subject.$inferInsert;
type NewDeadline = typeof deadline.$inferInsert;

let codeCounter = 0;
/** A distinct subject code per insert, so only the constraint under test can fail. */
const uniqueCode = () => {
  codeCounter += 1;
  return `SUBJ${String(codeCounter)}`;
};

const DUE_AT = new Date('2026-12-18T22:59:00Z');

const newSubject = (overrides: Partial<NewSubject> = {}): NewSubject => ({
  code: uniqueCode(),
  name: 'Procedural programming',
  color: '#1a2b3c',
  ...overrides,
});

const insertSubject = async (overrides: Partial<NewSubject> = {}) => {
  const [row] = await db.insert(subject).values(newSubject(overrides)).returning();
  if (row === undefined) throw new Error('Insert returned no subject');
  return row;
};

const newDeadline = (overrides: Partial<NewDeadline> = {}): NewDeadline => ({
  title: 'Project handover',
  dueAt: DUE_AT,
  ...overrides,
});

const insertDeadline = async (overrides: Partial<NewDeadline> = {}) => {
  const [row] = await db.insert(deadline).values(newDeadline(overrides)).returning();
  if (row === undefined) throw new Error('Insert returned no deadline');
  return row;
};

describe('subject', () => {
  it('starts active', async () => {
    const values = newSubject();
    const row = await insertSubject(values);

    expect(row).toMatchObject({ ...values, status: 'active' });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps one subject per code, archived ones included', async () => {
    const { code } = await insertSubject({ status: 'archived' });

    await expectViolation(db.insert(subject).values(newSubject({ code })), 'subject_code_unique');
  });

  it.each([
    ['without a hash', '1a2b3c4'],
    ['in upper case', '#1A2B3C'],
    ['in the short form', '#abc'],
    ['with a non-hex digit', '#1a2b3g'],
  ])('rejects a colour %s', async (_case, color) => {
    await expectViolation(db.insert(subject).values(newSubject({ color })), 'subject_color_check');
  });
});

describe('deadline', () => {
  it('starts open with the documented defaults', async () => {
    const row = await insertDeadline();

    expect(row).toMatchObject({
      title: 'Project handover',
      subjectId: null,
      dueAt: DUE_AT,
      priority: 'medium',
      status: 'open',
      completedAt: null,
      notes: '',
      reminderOffsetsDays: null,
    });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('accepts a done deadline with completed_at', async () => {
    const completedAt = new Date('2026-12-17T10:00:00Z');

    expect(await insertDeadline({ status: 'done', completedAt })).toMatchObject({
      status: 'done',
      completedAt,
    });
  });

  it.each<[string, Partial<NewDeadline>, string]>([
    ['a done deadline without completed_at', { status: 'done' }, 'completed_at_check'],
    ['completed_at on an open deadline', { completedAt: DUE_AT }, 'completed_at_check'],
    ['an empty title', { title: '' }, 'title_check'],
    ['a title over 200 characters', { title: 'x'.repeat(201) }, 'title_check'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    await expectViolation(
      db.insert(deadline).values(newDeadline(overrides)),
      `deadline_${constraint}`,
    );
  });

  it.each([
    ['1 character', 'x'],
    ['200 characters, counted as characters and not bytes', 'ž'.repeat(200)],
  ])('accepts a title of %s', async (_case, title) => {
    expect((await insertDeadline({ title })).title).toBe(title);
  });

  it.each<[string, number[]]>([
    ['no reminders', []],
    ['its own reminders', [7, 1]],
  ])('stores %s as an override of the default offsets', async (_case, reminderOffsetsDays) => {
    expect(await insertDeadline({ reminderOffsetsDays })).toMatchObject({ reminderOffsetsDays });
  });

  it('keeps a subject that has deadlines from being deleted', async () => {
    const { id: subjectId } = await insertSubject();
    const { id: deadlineId } = await insertDeadline({ subjectId });

    await expectViolation(
      db.delete(subject).where(eq(subject.id, subjectId)),
      'deadline_subject_id_subject_id_fk',
    );

    await db.delete(deadline).where(eq(deadline.id, deadlineId));
    await db.delete(subject).where(eq(subject.id, subjectId));
    expect(await db.select().from(subject).where(eq(subject.id, subjectId))).toEqual([]);
  });

  it('rejects an unknown subject', async () => {
    await expectViolation(
      db
        .insert(deadline)
        .values(newDeadline({ subjectId: '019b0000-0000-7000-8000-000000000000' })),
      'deadline_subject_id_subject_id_fk',
    );
  });
});
