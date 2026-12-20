import { describe, expect, it } from 'vitest';
import {
  inboxConversionResponseSchema,
  inboxItemCreateRequestSchema,
  inboxListQuerySchema,
  inboxListResponseSchema,
} from './inbox.ts';

const openItem = {
  id: '0193c7a0-0000-7000-8000-000000000001',
  body: 'Read https://example.com/a',
  url: 'https://example.com/a',
  source: 'app',
  status: 'open',
  convertedDeadlineId: null,
  triagedAt: null,
  createdAt: '2026-12-20T08:00:00.000Z',
};

const deadline = {
  id: '0193c7a0-0000-7000-8000-000000000002',
  title: 'Project handover',
  subjectId: null,
  dueAt: '2026-12-28T22:59:00.000Z',
  priority: 'medium',
  status: 'open',
  completedAt: null,
  notes: '',
  reminderOffsetsDays: null,
  createdAt: '2026-12-20T09:00:00.000Z',
  updatedAt: '2026-12-20T09:00:00.000Z',
};

const convertedItem = {
  ...openItem,
  source: 'telegram',
  url: null,
  status: 'converted',
  convertedDeadlineId: deadline.id,
  triagedAt: '2026-12-20T09:00:00.000Z',
};

describe('inboxItemCreateRequestSchema', () => {
  it.each([
    ['one character', 'x', 'x'],
    ['4000 characters', 'x'.repeat(4000), 'x'.repeat(4000)],
    ['padding, trimmed', `\n  ${'x'.repeat(4000)}  \n`, 'x'.repeat(4000)],
    ['inner line breaks, kept', 'first\n\nsecond', 'first\n\nsecond'],
  ])('accepts a body with %s', (_case, body, expected) => {
    expect(inboxItemCreateRequestSchema.parse({ body })).toEqual({ body: expected });
  });

  it.each([
    ['an empty body', { body: '' }],
    ['a body of whitespace only', { body: ' \n ' }],
    ['a body over 4000 characters', { body: 'x'.repeat(4001) }],
    ['a body that is not text', { body: 1 }],
    ['a missing body', {}],
  ])('rejects %s', (_case, request) => {
    expect(inboxItemCreateRequestSchema.safeParse(request).success).toBe(false);
  });

  it('drops a source and a link chosen by the client', () => {
    const request = { body: 'Note', source: 'telegram', url: 'https://example.com' };
    expect(inboxItemCreateRequestSchema.parse(request)).toEqual({ body: 'Note' });
  });
});

describe('inboxListQuerySchema', () => {
  it.each([
    [{}, { view: 'open' }],
    [{ view: 'open' }, { view: 'open' }],
    [{ view: 'history' }, { view: 'history' }],
  ])('reads %j as %j', (query, expected) => {
    expect(inboxListQuerySchema.parse(query)).toStrictEqual(expected);
  });

  it.each([{ view: 'archived' }, { view: '' }])('rejects %j', (query) => {
    expect(inboxListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('inboxListResponseSchema', () => {
  it('accepts open, archived and converted items, also without their deadline', () => {
    const response = {
      items: [
        openItem,
        { ...openItem, status: 'archived', triagedAt: '2026-12-20T09:00:00.000Z' },
        convertedItem,
        { ...convertedItem, convertedDeadlineId: null },
      ],
    };
    expect(inboxListResponseSchema.parse(response)).toEqual(response);
  });
});

describe('inboxConversionResponseSchema', () => {
  it('accepts the item with the deadline made from it', () => {
    const response = { item: convertedItem, deadline };
    expect(inboxConversionResponseSchema.parse(response)).toEqual(response);
  });
});
