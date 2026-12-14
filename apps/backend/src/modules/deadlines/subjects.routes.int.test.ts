import { randomUUID } from 'node:crypto';
import {
  errorResponseSchema,
  subjectListResponseSchema,
  subjectSchema,
  type SubjectCreateRequest,
} from '@projectu/core-schemas';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import { subject } from '../../db/schema/index.ts';
import { createSubjectRepository } from './subjects.repository.ts';

const database = await createTestDatabase();
const { db } = database;

let app = buildTestApp();
let cookie = '';

beforeEach(async () => {
  await db.delete(subject);
  const testSessions = createTestSessions();
  app = buildTestApp({
    sessions: testSessions.sessions,
    subjects: { subjects: createSubjectRepository(db) },
  });
  cookie = await testSessions.signIn();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await database.drop();
});

const createBody = (overrides: Partial<SubjectCreateRequest> = {}): SubjectCreateRequest => ({
  code: 'PRPR',
  name: 'Procedural programming',
  color: '#1a2b3c',
  ...overrides,
});

const post = (body: object) =>
  app.inject({
    method: 'POST',
    url: '/api/subjects',
    headers: { cookie, origin: testAppOrigin },
    payload: body,
  });

const patch = (id: string, body: object) =>
  app.inject({
    method: 'PATCH',
    url: `/api/subjects/${id}`,
    headers: { cookie, origin: testAppOrigin },
    payload: body,
  });

const created = async (overrides: Partial<SubjectCreateRequest> = {}) => {
  const response = await post(createBody(overrides));
  expect(response.statusCode).toBe(201);
  return subjectSchema.parse(response.json());
};

const listSubjects = async () => {
  const response = await app.inject({ method: 'GET', url: '/api/subjects', headers: { cookie } });
  expect(response.statusCode).toBe(200);
  return subjectListResponseSchema.parse(response.json()).subjects;
};

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

describe('GET /api/subjects', () => {
  it('lists active subjects first, then archived ones, each by code', async () => {
    for (const code of ['PRPR', 'ALG', 'OOP', 'DSA']) {
      const { id } = await created({ code });
      if (code === 'ALG' || code === 'DSA') {
        await patch(id, { status: 'archived' });
      }
    }

    expect((await listSubjects()).map(({ code, status }) => [code, status])).toEqual([
      ['OOP', 'active'],
      ['PRPR', 'active'],
      ['ALG', 'archived'],
      ['DSA', 'archived'],
    ]);
  });

  it('returns an empty list when there are no subjects', async () => {
    expect(await listSubjects()).toEqual([]);
  });
});

describe('POST /api/subjects', () => {
  it('stores an active subject and returns it', async () => {
    const response = await post(createBody({ name: '  Procedural programming ' }));

    expect(response.statusCode).toBe(201);
    const [row] = await db.select().from(subject);
    expect(response.json()).toStrictEqual({ id: row?.id, ...createBody(), status: 'active' });
    expect(await listSubjects()).toEqual([response.json()]);
  });

  it.each(['active', 'archived'])('answers 409 for the code of an %s subject', async (status) => {
    const existing = await created();
    await patch(existing.id, { status });

    const response = await post(createBody({ name: 'Another one' }));

    expect(response.statusCode).toBe(409);
    expect(errorCodeOf(response)).toBe('subject-code-taken');
    expect(await listSubjects()).toEqual([{ ...existing, status }]);
  });

  it.each([
    ['a lower-case code', createBody({ code: 'prpr' })],
    ['an empty name', createBody({ name: ' ' })],
    ['an upper-case colour', createBody({ color: '#1A2B3C' })],
    ['a missing colour', { code: 'PRPR', name: 'Procedural programming' }],
  ])('rejects %s with 400 and stores nothing', async (_case, body) => {
    const response = await post(body);

    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
    expect(await listSubjects()).toEqual([]);
  });
});

describe('PATCH /api/subjects/:id', () => {
  it('changes the code, name and colour', async () => {
    const existing = await created();
    const other = await created({ code: 'OOP' });
    const changes = { code: 'ALG', name: 'Algorithms', color: '#00ff00' };

    const response = await patch(existing.id, changes);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ ...existing, ...changes });
    expect(await listSubjects()).toEqual([{ ...existing, ...changes }, other]);
  });

  it('archives a subject and activates it again, keeping the rest', async () => {
    const existing = await created();

    const archived = await patch(existing.id, { status: 'archived' });
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toStrictEqual({ ...existing, status: 'archived' });

    const activated = await patch(existing.id, { status: 'active' });
    expect(activated.json()).toStrictEqual(existing);
  });

  it('accepts the code the subject already has', async () => {
    const existing = await created();

    const response = await patch(existing.id, { code: existing.code, name: 'Programming' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ ...existing, name: 'Programming' });
  });

  it('returns the subject unchanged for an empty change', async () => {
    const existing = await created();

    const response = await patch(existing.id, {});

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(existing);
  });

  it('answers 409 for the code of another subject and changes nothing', async () => {
    const existing = await created();
    const other = await created({ code: 'OOP' });

    const response = await patch(existing.id, { code: 'OOP', name: 'Renamed' });

    expect(response.statusCode).toBe(409);
    expect(errorCodeOf(response)).toBe('subject-code-taken');
    expect(await listSubjects()).toEqual([other, existing]);
  });

  it.each([{ name: 'Renamed' }, {}])('answers 404 for an unknown id with %j', async (changes) => {
    const response = await patch(randomUUID(), changes);

    expect(response.statusCode).toBe(404);
    expect(errorCodeOf(response)).toBe('subject-not-found');
  });

  it('answers 400 for a malformed id or an invalid value', async () => {
    const existing = await created();

    for (const response of [
      await patch('not-a-uuid', { name: 'Renamed' }),
      await patch(existing.id, { status: 'deleted' }),
    ]) {
      expect(response.statusCode).toBe(400);
      expect(errorCodeOf(response)).toBe('validation');
    }
    expect(await listSubjects()).toEqual([existing]);
  });
});

describe('access', () => {
  it.each([
    ['GET', '/api/subjects'],
    ['POST', '/api/subjects'],
    ['PATCH', `/api/subjects/${randomUUID()}`],
  ] as const)('answers %s %s with 401 without a session', async (method, url) => {
    const response = await app.inject({ method, url, headers: { origin: testAppOrigin } });

    expect(response.statusCode).toBe(401);
    expect(errorCodeOf(response)).toBe('unauthorized');
  });
});
