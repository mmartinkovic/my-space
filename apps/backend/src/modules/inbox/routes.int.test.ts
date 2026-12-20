import { randomUUID } from 'node:crypto';
import {
  deadlineListResponseSchema,
  errorResponseSchema,
  inboxConversionResponseSchema,
  inboxItemSchema,
  inboxListResponseSchema,
  type DeadlineCreateRequest,
} from '@projectu/core-schemas';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import { deadline, inboxItem } from '../../db/schema/index.ts';
import { createDeadlineRepository } from '../deadlines/repository.ts';
import { createInboxRepository } from './repository.ts';

const database = await createTestDatabase();
const { db } = database;

const capturedAt = new Date('2026-12-20T10:00:00Z');
const triagedAt = new Date('2026-12-21T08:15:00Z');

let now = capturedAt;
let app = buildTestApp();
let cookie = '';

beforeEach(async () => {
  await db.delete(inboxItem);
  await db.delete(deadline);
  now = capturedAt;
  const testSessions = createTestSessions();
  app = buildTestApp({
    sessions: testSessions.sessions,
    inbox: { inbox: createInboxRepository(db), clock: () => now },
    deadlines: { deadlines: createDeadlineRepository(db), clock: () => now },
  });
  cookie = await testSessions.signIn();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

const deadlineBody = (overrides: Partial<DeadlineCreateRequest> = {}): DeadlineCreateRequest => ({
  title: 'Project handover',
  dueAt: '2026-12-23T22:59:00.000Z',
  notes: 'Project handover, two files',
  ...overrides,
});

const get = (query = '') =>
  app.inject({ method: 'GET', url: `/api/inbox${query}`, headers: { cookie } });

const post = (path: string, body?: object) =>
  app.inject({
    method: 'POST',
    url: `/api/inbox${path}`,
    headers: { cookie, origin: testAppOrigin },
    ...(body === undefined ? {} : { payload: body }),
  });

const capture = (body: object) => post('', body);
const archive = (id: string) => post(`/${id}/archive`);
const convert = (id: string, body: object = deadlineBody()) =>
  post(`/${id}/convert-to-deadline`, body);

const remove = (id: string) =>
  app.inject({
    method: 'DELETE',
    url: `/api/inbox/${id}`,
    headers: { cookie, origin: testAppOrigin },
  });

const captured = async (body = 'Buy a network cable') => {
  const response = await capture({ body });
  expect(response.statusCode).toBe(201);
  return inboxItemSchema.parse(response.json());
};

const listItems = async (query = '') => {
  const response = await get(query);
  expect(response.statusCode).toBe(200);
  return inboxListResponseSchema.parse(response.json()).items;
};

const listBodies = async (query = '') => (await listItems(query)).map(({ body }) => body);

const listDeadlines = async () => {
  const response = await app.inject({ method: 'GET', url: '/api/deadlines', headers: { cookie } });
  expect(response.statusCode).toBe(200);
  return deadlineListResponseSchema.parse(response.json()).deadlines;
};

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

describe('POST /api/inbox', () => {
  it('stores an open item from the app with the first link of its body', async () => {
    const response = await capture({
      body: '  Read HTTPS://example.com/rfc, then https://example.org ',
      source: 'telegram',
    });

    expect(response.statusCode).toBe(201);
    const [row] = await db.select().from(inboxItem);
    expect(response.json()).toStrictEqual({
      id: row?.id,
      body: 'Read HTTPS://example.com/rfc, then https://example.org',
      url: 'https://example.com/rfc',
      source: 'app',
      status: 'open',
      convertedDeadlineId: null,
      triagedAt: null,
      createdAt: capturedAt.toISOString(),
    });
  });

  it.each([
    ['an empty body', { body: '  ' }],
    ['a body that is too long', { body: 'a'.repeat(4001) }],
    ['no body', {}],
  ])('rejects %s with 400 and stores nothing', async (_case, body) => {
    const response = await capture(body);

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await listItems()).toEqual([]);
  });
});

describe('GET /api/inbox', () => {
  it('returns the open items, the latest captured first, unless asked otherwise', async () => {
    await captured('First');
    now = new Date(capturedAt.getTime() + 60_000);
    await captured('Second');
    const archived = await captured('Archived');
    await archive(archived.id);

    expect(await listBodies()).toEqual(['Second', 'First']);
    expect(await listBodies('?view=open')).toEqual(['Second', 'First']);
  });

  it('returns the triaged items in the history, the latest triaged first', async () => {
    const archived = await captured('Archived');
    const converted = await captured('Converted');
    await captured('Still open');
    now = triagedAt;
    await archive(archived.id);
    now = new Date(triagedAt.getTime() + 60_000);
    await convert(converted.id);

    expect(await listBodies('?view=history')).toEqual(['Converted', 'Archived']);
  });

  it('rejects an unknown view with 400', async () => {
    const response = await get('?view=all');

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
  });
});

describe('POST /api/inbox/:id/archive', () => {
  it('archives an open item', async () => {
    const item = await captured();
    now = triagedAt;

    const response = await archive(item.id);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({
      ...item,
      status: 'archived',
      triagedAt: triagedAt.toISOString(),
    });
  });

  it('refuses an item that is no longer open with 409', async () => {
    const item = await captured();
    await archive(item.id);

    const response = await archive(item.id);

    expect(response.statusCode).toBe(409);
    expect(errorCodeOf(response)).toBe('inbox-item-not-open');
  });
});

describe('POST /api/inbox/:id/convert-to-deadline', () => {
  it('creates the deadline and marks the item converted to it', async () => {
    const item = await captured('Project handover, two files');
    now = triagedAt;

    const response = await convert(item.id, deadlineBody({ priority: 'high' }));

    expect(response.statusCode).toBe(200);
    const { item: convertedItem, deadline: created } = inboxConversionResponseSchema.parse(
      response.json(),
    );
    expect(created).toMatchObject({
      title: 'Project handover',
      dueAt: '2026-12-23T22:59:00.000Z',
      priority: 'high',
      notes: 'Project handover, two files',
      status: 'open',
      createdAt: triagedAt.toISOString(),
    });
    expect(convertedItem).toStrictEqual({
      ...item,
      status: 'converted',
      convertedDeadlineId: created.id,
      triagedAt: triagedAt.toISOString(),
    });
    expect(await listDeadlines()).toEqual([created]);
  });

  it('rejects a subject that does not exist with 400 and leaves the item open', async () => {
    const item = await captured();

    const response = await convert(item.id, deadlineBody({ subjectId: randomUUID() }));

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('unknown-subject');
    expect(await listItems()).toEqual([item]);
    expect(await listDeadlines()).toEqual([]);
  });

  it('rejects an invalid deadline with 400 and leaves the item open', async () => {
    const item = await captured();

    const response = await convert(item.id, { title: '', dueAt: '2026-12-23T22:59:00.000Z' });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await listItems()).toEqual([item]);
    expect(await listDeadlines()).toEqual([]);
  });

  it('refuses an item that is no longer open with 409 and creates no deadline', async () => {
    const item = await captured();
    await convert(item.id);

    const response = await convert(item.id);

    expect(response.statusCode).toBe(409);
    expect(errorCodeOf(response)).toBe('inbox-item-not-open');
    expect(await listDeadlines()).toHaveLength(1);
  });
});

describe('DELETE /api/inbox/:id', () => {
  it('deletes only this item', async () => {
    const kept = await captured('Kept');
    const { id } = await captured('Deleted');

    const response = await remove(id);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(await listItems()).toEqual([kept]);
  });

  it('deletes a converted item and keeps its deadline', async () => {
    const item = await captured();
    await convert(item.id);

    const response = await remove(item.id);

    expect(response.statusCode).toBe(204);
    expect(await listItems('?view=history')).toEqual([]);
    expect(await listDeadlines()).toHaveLength(1);
  });
});

describe('a single item', () => {
  it.each([
    ['archive', archive],
    ['convert', (id: string) => convert(id)],
    ['delete', remove],
  ])('%s answers 404 for a missing id and 400 for a malformed one', async (_action, send) => {
    const missing = await send(randomUUID());
    expect(missing.statusCode).toBe(404);
    expect(errorCodeOf(missing)).toBe('inbox-item-not-found');

    const malformed = await send('not-a-uuid');
    expect(malformed.statusCode).toBe(400);
    expect(errorCodeOf(malformed)).toBe('validation');
  });
});

describe('access', () => {
  it.each([
    ['GET', '/api/inbox'],
    ['POST', '/api/inbox'],
    ['POST', `/api/inbox/${randomUUID()}/archive`],
    ['POST', `/api/inbox/${randomUUID()}/convert-to-deadline`],
    ['DELETE', `/api/inbox/${randomUUID()}`],
  ] as const)('answers %s %s with 401 without a session', async (method, url) => {
    const response = await app.inject({ method, url, headers: { origin: testAppOrigin } });

    expect(response.statusCode).toBe(401);
    expect(errorCodeOf(response)).toBe('unauthorized');
  });
});
