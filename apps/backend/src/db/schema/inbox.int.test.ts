import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { inboxItem } from './inbox.ts';
import { deadline } from './school.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

type NewInboxItem = typeof inboxItem.$inferInsert;

const TRIAGED_AT = new Date('2026-12-18T10:00:00Z');

const newItem = (overrides: Partial<NewInboxItem> = {}): NewInboxItem => ({
  body: 'Ask about the project topic',
  source: 'app',
  ...overrides,
});

const insertItem = async (overrides: Partial<NewInboxItem> = {}) => {
  const [row] = await db.insert(inboxItem).values(newItem(overrides)).returning();
  if (row === undefined) throw new Error('Insert returned no inbox item');
  return row;
};

const insertDeadline = async () => {
  const [row] = await db
    .insert(deadline)
    .values({ title: 'Project handover', dueAt: new Date('2026-12-20T22:59:00Z') })
    .returning();
  if (row === undefined) throw new Error('Insert returned no deadline');
  return row;
};

describe('inbox_item', () => {
  it('starts open, without a link', async () => {
    const row = await insertItem();

    expect(row).toMatchObject({
      body: 'Ask about the project topic',
      url: null,
      source: 'app',
      status: 'open',
      convertedDeadlineId: null,
      triagedAt: null,
    });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.createdAt).toBeInstanceOf(Date);
  });

  it.each([
    ['1 character', 'x'],
    ['4000 characters, counted as characters and not bytes', 'ž'.repeat(4000)],
  ])('accepts a body of %s', async (_case, body) => {
    expect((await insertItem({ body })).body).toBe(body);
  });

  it.each(['http://example.com', 'https://example.com/a?b=c'])(
    'accepts the url %s',
    async (url) => {
      expect((await insertItem({ url })).url).toBe(url);
    },
  );

  it('accepts an archived item with triaged_at', async () => {
    expect(await insertItem({ status: 'archived', triagedAt: TRIAGED_AT })).toMatchObject({
      status: 'archived',
      triagedAt: TRIAGED_AT,
    });
  });

  it.each<[string, Partial<NewInboxItem>, string]>([
    ['an empty body', { body: '' }, 'body_check'],
    ['a body over 4000 characters', { body: 'x'.repeat(4001) }, 'body_check'],
    ['a url without a scheme', { url: 'example.com' }, 'url_check'],
    ['a url with another scheme', { url: 'ftp://example.com' }, 'url_check'],
    ['a url with text before the scheme', { url: 'see https://example.com' }, 'url_check'],
    ['an empty url', { url: '' }, 'url_check'],
    ['triaged_at on an open item', { triagedAt: TRIAGED_AT }, 'triaged_at_check'],
    ['an archived item without triaged_at', { status: 'archived' }, 'triaged_at_check'],
    ['a converted item without triaged_at', { status: 'converted' }, 'triaged_at_check'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    await expectViolation(
      db.insert(inboxItem).values(newItem(overrides)),
      `inbox_item_${constraint}`,
    );
  });

  it.each<[string, Partial<NewInboxItem>]>([
    ['an open item', {}],
    ['an archived item', { status: 'archived', triagedAt: TRIAGED_AT }],
  ])('rejects a target deadline on %s', async (_case, overrides) => {
    const { id: convertedDeadlineId } = await insertDeadline();

    await expectViolation(
      db.insert(inboxItem).values(newItem({ ...overrides, convertedDeadlineId })),
      'inbox_item_converted_check',
    );
  });

  it('keeps a converted item when its target deadline is deleted', async () => {
    const { id: convertedDeadlineId } = await insertDeadline();
    const item = await insertItem({
      status: 'converted',
      convertedDeadlineId,
      triagedAt: TRIAGED_AT,
    });
    expect(item.convertedDeadlineId).toBe(convertedDeadlineId);

    await db.delete(deadline).where(eq(deadline.id, convertedDeadlineId));

    expect(await db.select().from(inboxItem).where(eq(inboxItem.id, item.id))).toEqual([
      { ...item, convertedDeadlineId: null },
    ]);
  });

  it('rejects an unknown target deadline', async () => {
    await expectViolation(
      db.insert(inboxItem).values(
        newItem({
          status: 'converted',
          convertedDeadlineId: '019b0000-0000-7000-8000-000000000000',
          triagedAt: TRIAGED_AT,
        }),
      ),
      'inbox_item_converted_deadline_id_deadline_id_fk',
    );
  });
});
