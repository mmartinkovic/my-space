import { describe, expect, it } from 'vitest';
import {
  deadlineCreateRequestSchema,
  deadlineListQuerySchema,
  deadlineListResponseSchema,
  deadlineUpdateRequestSchema,
} from './deadlines.ts';

const subjectId = '6f1b6c1e-2a43-4d1b-9a55-3a0e7d1f4c21';

const createRequest = (overrides: Record<string, unknown> = {}) => ({
  title: 'Project handover',
  dueAt: '2026-12-18T22:59:00Z',
  ...overrides,
});

/** Values refused by both the create and the update request. */
const invalidMembers: [string, Record<string, unknown>][] = [
  ['an empty title', { title: '' }],
  ['a title of whitespace only', { title: '   ' }],
  ['a title over 200 characters', { title: 'x'.repeat(201) }],
  ['a subject id that is not a UUID', { subjectId: 'PRPR' }],
  ['a date without a time', { dueAt: '2026-12-18' }],
  ['a local time without an offset', { dueAt: '2026-12-18T23:59:00' }],
  ['a day that does not exist', { dueAt: '2026-02-30T12:00:00Z' }],
  ['an unknown priority', { priority: 'urgent' }],
  ['notes over 4000 characters', { notes: 'x'.repeat(4001) }],
  ['a reminder on the due day', { reminderOffsetsDays: [0] }],
  ['a reminder over 30 days ahead', { reminderOffsetsDays: [31] }],
  ['a fractional reminder offset', { reminderOffsetsDays: [1.5] }],
  ['duplicate reminder offsets', { reminderOffsetsDays: [3, 1, 3] }],
];

describe('deadlineCreateRequestSchema', () => {
  it('fills in the defaults', () => {
    expect(deadlineCreateRequestSchema.parse(createRequest())).toEqual({
      title: 'Project handover',
      subjectId: null,
      dueAt: new Date('2026-12-18T22:59:00Z'),
      priority: 'medium',
      notes: '',
      reminderOffsetsDays: null,
    });
  });

  it('keeps every member that is given', () => {
    const members = {
      subjectId,
      priority: 'high',
      notes: 'Hand in through the faculty system',
      reminderOffsetsDays: [7, 1],
    };
    expect(deadlineCreateRequestSchema.parse(createRequest(members))).toMatchObject(members);
  });

  it.each([
    ['a title of one character', 'x', 'x'],
    ['a title of 200 characters', 'x'.repeat(200), 'x'.repeat(200)],
    ['a padded title, trimmed', `  ${'x'.repeat(200)}  `, 'x'.repeat(200)],
  ])('accepts %s', (_case, title, expected) => {
    expect(deadlineCreateRequestSchema.parse(createRequest({ title })).title).toBe(expected);
  });

  it('reads a due time with an offset as the same instant', () => {
    const parsed = deadlineCreateRequestSchema.parse(
      createRequest({ dueAt: '2026-12-18T23:59:00+01:00' }),
    );
    expect(parsed.dueAt).toEqual(new Date('2026-12-18T22:59:00Z'));
  });

  it.each([
    ['the settings default', null],
    ['no reminders', []],
    ['both bounds', [30, 1]],
  ])('accepts reminder offsets: %s', (_case, reminderOffsetsDays) => {
    const parsed = deadlineCreateRequestSchema.parse(createRequest({ reminderOffsetsDays }));
    expect(parsed.reminderOffsetsDays).toEqual(reminderOffsetsDays);
  });

  it.each([
    ...invalidMembers,
    ['a missing title', { title: undefined }],
    ['a missing due time', { dueAt: undefined }],
  ])('rejects %s', (_case, overrides) => {
    expect(deadlineCreateRequestSchema.safeParse(createRequest(overrides)).success).toBe(false);
  });
});

describe('deadlineUpdateRequestSchema', () => {
  it.each<[string, Record<string, unknown>]>([
    ['a title', { title: 'Essay' }],
    ['a status', { status: 'done' }],
    ['a removed subject', { subjectId: null }],
    ['reminders back to the settings default', { reminderOffsetsDays: null }],
    ['nothing', {}],
  ])('returns only the members that are present: %s', (_case, request) => {
    expect(deadlineUpdateRequestSchema.parse(request)).toStrictEqual(request);
  });

  it.each([...invalidMembers, ['an unknown status', { status: 'archived' }]])(
    'rejects %s',
    (_case, request) => {
      expect(deadlineUpdateRequestSchema.safeParse(request).success).toBe(false);
    },
  );
});

describe('deadlineListQuerySchema', () => {
  it.each([
    [{}, { status: 'open' }],
    [{ status: 'done' }, { status: 'done' }],
    [{ subjectId }, { status: 'open', subjectId }],
  ])('reads %j as %j', (query, expected) => {
    expect(deadlineListQuerySchema.parse(query)).toStrictEqual(expected);
  });

  it.each([{ status: 'all' }, { subjectId: 'PRPR' }])('rejects %j', (query) => {
    expect(deadlineListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('deadlineListResponseSchema', () => {
  it('accepts an open and a done deadline', () => {
    const open = {
      id: '0193c7a0-0000-7000-8000-000000000001',
      title: 'Project handover',
      subjectId: null,
      dueAt: '2026-12-18T22:59:00.000Z',
      priority: 'medium',
      status: 'open',
      completedAt: null,
      notes: '',
      reminderOffsetsDays: null,
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: '2026-12-01T08:00:00.000Z',
    };
    const done = {
      ...open,
      subjectId,
      status: 'done',
      completedAt: '2026-12-14T10:00:00.000Z',
      reminderOffsetsDays: [3, 1],
    };
    const response = { deadlines: [open, done] };
    expect(deadlineListResponseSchema.parse(response)).toEqual(response);
  });
});
