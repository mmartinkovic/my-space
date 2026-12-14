import { randomUUID } from 'node:crypto';
import {
  deadlineListResponseSchema,
  deadlineSchema,
  errorResponseSchema,
  type DeadlineCreateRequest,
} from '@projectu/core-schemas';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import { deadline, subject } from '../../db/schema/index.ts';
import { createDeadlineRepository } from './repository.ts';

const database = await createTestDatabase();
const { db } = database;

const startedAt = new Date('2026-12-14T10:00:00Z');
const later = new Date('2026-12-15T09:30:00Z');
const dayMs = 24 * 60 * 60 * 1000;

let now = startedAt;
let app = buildTestApp();
let cookie = '';

beforeEach(async () => {
  await db.delete(deadline);
  await db.delete(subject);
  now = startedAt;
  const testSessions = createTestSessions();
  app = buildTestApp({
    sessions: testSessions.sessions,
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

const createBody = (overrides: Partial<DeadlineCreateRequest> = {}): DeadlineCreateRequest => ({
  title: 'Project handover',
  dueAt: '2026-12-18T22:59:00.000Z',
  ...overrides,
});

const get = (path = '') =>
  app.inject({ method: 'GET', url: `/api/deadlines${path}`, headers: { cookie } });

const post = (body: object) =>
  app.inject({
    method: 'POST',
    url: '/api/deadlines',
    headers: { cookie, origin: testAppOrigin },
    payload: body,
  });

const patch = (id: string, body: object) =>
  app.inject({
    method: 'PATCH',
    url: `/api/deadlines/${id}`,
    headers: { cookie, origin: testAppOrigin },
    payload: body,
  });

const remove = (id: string) =>
  app.inject({
    method: 'DELETE',
    url: `/api/deadlines/${id}`,
    headers: { cookie, origin: testAppOrigin },
  });

const created = async (overrides: Partial<DeadlineCreateRequest> = {}) => {
  const response = await post(createBody(overrides));
  expect(response.statusCode).toBe(201);
  return deadlineSchema.parse(response.json());
};

const insertSubject = async (code: string): Promise<string> => {
  const [row] = await db
    .insert(subject)
    .values({ code, name: `Subject ${code}`, color: '#1a2b3c' })
    .returning();
  if (row === undefined) throw new Error('Insert returned no subject');
  return row.id;
};

const listDeadlines = async (query = '') => {
  const response = await get(query);
  expect(response.statusCode).toBe(200);
  return deadlineListResponseSchema.parse(response.json()).deadlines;
};

const listTitles = async (query = '') => (await listDeadlines(query)).map(({ title }) => title);

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

describe('POST /api/deadlines', () => {
  it('stores an open deadline with the defaults and returns it', async () => {
    const response = await post({ title: '  Essay ', dueAt: '2026-12-18T23:59:00+01:00' });

    expect(response.statusCode).toBe(201);
    const [row] = await db.select().from(deadline);
    expect(response.json()).toStrictEqual({
      id: row?.id,
      title: 'Essay',
      subjectId: null,
      dueAt: '2026-12-18T22:59:00.000Z',
      priority: 'medium',
      status: 'open',
      completedAt: null,
      notes: '',
      reminderOffsetsDays: null,
      createdAt: startedAt.toISOString(),
      updatedAt: startedAt.toISOString(),
    });
  });

  it('stores every field that is given', async () => {
    const values = createBody({
      priority: 'high',
      notes: 'Two files',
      reminderOffsetsDays: [7, 1],
    });
    const subjectId = await insertSubject('PRPR');

    const response = await post({ ...values, subjectId });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ ...values, subjectId });
  });

  it.each([
    ['an empty title', { title: ' ' }],
    ['a title that is too long', { title: 'a'.repeat(201) }],
    ['a due time without a zone', { dueAt: '2026-12-18T23:59:00' }],
    ['an unknown priority', { priority: 'urgent' }],
    ['a reminder offset out of range', { reminderOffsetsDays: [31] }],
    ['a malformed subject id', { subjectId: 'PRPR' }],
  ])('rejects %s with 400 and stores nothing', async (_case, overrides) => {
    const response = await post({ ...createBody(), ...overrides });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await listDeadlines()).toEqual([]);
  });

  it('rejects a subject that does not exist with 400 and stores nothing', async () => {
    const response = await post({ ...createBody(), subjectId: randomUUID() });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('unknown-subject');
    expect(await listDeadlines()).toEqual([]);
  });
});

describe('GET /api/deadlines', () => {
  it('returns the open deadlines by due time unless asked otherwise', async () => {
    await created({ title: 'Later', dueAt: '2026-12-20T10:00:00Z' });
    await created({ title: 'Overdue', dueAt: '2026-12-13T10:00:00Z' });
    const finished = await created({ title: 'Finished' });
    await patch(finished.id, { status: 'done' });

    expect(await listTitles()).toEqual(['Overdue', 'Later']);
    expect(await listTitles('?status=open')).toEqual(['Overdue', 'Later']);
    expect(await listTitles('?status=done')).toEqual(['Finished']);
  });

  it('leaves out deadlines completed more than 60 days ago', async () => {
    const { id } = await created({ title: 'Finished' });
    await patch(id, { status: 'done' });

    now = new Date(startedAt.getTime() + 60 * dayMs);
    expect(await listTitles('?status=done')).toEqual(['Finished']);
    now = new Date(startedAt.getTime() + 61 * dayMs);
    expect(await listTitles('?status=done')).toEqual([]);
  });

  it('filters by subject', async () => {
    const subjectId = await insertSubject('PRPR');
    await created({ title: 'Without a subject' });
    const ofSubject = await post({ ...createBody({ title: 'Of the subject' }), subjectId });
    expect(ofSubject.statusCode).toBe(201);

    expect(await listTitles(`?subjectId=${subjectId}`)).toEqual(['Of the subject']);
    expect(await listTitles(`?subjectId=${randomUUID()}`)).toEqual([]);
  });

  it.each(['?status=archived', '?subjectId=PRPR'])('rejects %s with 400', async (query) => {
    const response = await get(query);

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
  });
});

describe('GET /api/deadlines/:id', () => {
  it('returns the deadline', async () => {
    const existing = await created();

    const response = await get(`/${existing.id}`);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(existing);
  });
});

describe('PATCH /api/deadlines/:id', () => {
  it('changes only the members that are present', async () => {
    const existing = await created({ priority: 'high', notes: 'Two files' });
    now = later;

    const response = await patch(existing.id, {
      title: 'New title',
      dueAt: '2026-12-21T10:00:00.000Z',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({
      ...existing,
      title: 'New title',
      dueAt: '2026-12-21T10:00:00.000Z',
      updatedAt: later.toISOString(),
    });
  });

  it('completes a deadline and opens it again', async () => {
    const existing = await created();
    now = later;

    const done = await patch(existing.id, { status: 'done' });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({ status: 'done', completedAt: later.toISOString() });

    const reopened = await patch(existing.id, { status: 'open' });
    expect(reopened.json()).toMatchObject({ status: 'open', completedAt: null });
  });

  it('assigns a subject and removes it again', async () => {
    const subjectId = await insertSubject('PRPR');
    const { id } = await created();

    expect((await patch(id, { subjectId })).json()).toMatchObject({ subjectId });
    expect((await patch(id, { subjectId: null })).json()).toMatchObject({ subjectId: null });
  });

  it('rejects a subject that does not exist with 400 and changes nothing', async () => {
    const existing = await created();

    const response = await patch(existing.id, { title: 'New title', subjectId: randomUUID() });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('unknown-subject');
    expect(await listDeadlines()).toEqual([existing]);
  });

  it('rejects an invalid value with 400 and changes nothing', async () => {
    const existing = await created();

    const response = await patch(existing.id, { title: '' });

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await listDeadlines()).toEqual([existing]);
  });
});

describe('DELETE /api/deadlines/:id', () => {
  it('deletes only this deadline', async () => {
    const kept = await created({ title: 'Kept' });
    const { id } = await created({ title: 'Deleted' });

    const response = await remove(id);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(await listDeadlines()).toEqual([kept]);
  });
});

describe('a single deadline', () => {
  it.each([
    ['GET', (id: string) => get(`/${id}`)],
    ['PATCH', (id: string) => patch(id, { title: 'New title' })],
    ['DELETE', remove],
  ])('%s answers 404 for a missing id and 400 for a malformed one', async (_method, send) => {
    const missing = await send(randomUUID());
    expect(missing.statusCode).toBe(404);
    expect(errorCodeOf(missing)).toBe('deadline-not-found');

    const malformed = await send('not-a-uuid');
    expect(malformed.statusCode).toBe(400);
    expect(errorCodeOf(malformed)).toBe('validation');
  });
});

describe('access', () => {
  it.each([
    ['GET', '/api/deadlines'],
    ['POST', '/api/deadlines'],
    ['GET', `/api/deadlines/${randomUUID()}`],
    ['PATCH', `/api/deadlines/${randomUUID()}`],
    ['DELETE', `/api/deadlines/${randomUUID()}`],
  ] as const)('answers %s %s with 401 without a session', async (method, url) => {
    const response = await app.inject({ method, url, headers: { origin: testAppOrigin } });

    expect(response.statusCode).toBe(401);
    expect(errorCodeOf(response)).toBe('unauthorized');
  });
});
