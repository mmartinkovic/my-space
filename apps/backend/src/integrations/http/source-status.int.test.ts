import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { dataSourceStatus } from '../../db/schema/index.ts';
import {
  createSourceStatus,
  type SourceOutage,
  type SourceOutageNotifier,
} from './source-status.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

const first = new Date('2026-03-01T12:00:00Z');
const second = new Date('2026-03-01T12:05:00Z');

let now = first;
const outages: SourceOutage[] = [];
const loggedErrors: object[] = [];

beforeEach(async () => {
  await db.delete(dataSourceStatus);
  now = first;
  outages.length = 0;
  loggedErrors.length = 0;
});

const createStatus = (
  notifyOutage: SourceOutageNotifier = (outage) => {
    outages.push(outage);
    return Promise.resolve();
  },
) =>
  createSourceStatus({
    db,
    clock: () => now,
    log: {
      info: () => undefined,
      warn: () => undefined,
      error: (fields) => loggedErrors.push(fields),
    },
    notifyOutage,
  });

const readStatus = async (source: 'jolpica' | 'openf1') => {
  const [row] = await db.select().from(dataSourceStatus).where(eq(dataSourceStatus.source, source));
  return row;
};

describe('source status', () => {
  it('creates the row with the first success', async () => {
    await createStatus().recordSuccess('jolpica');

    expect(await readStatus('jolpica')).toEqual({
      source: 'jolpica',
      lastSuccessAt: first,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
    });
  });

  it('counts failures per source and keeps the last success', async () => {
    const status = createStatus();
    await status.recordSuccess('jolpica');
    await status.recordFailure('jolpica', 'first error');
    now = second;
    await status.recordFailure('jolpica', 'second error');
    await status.recordFailure('openf1', 'other error');

    expect(await readStatus('jolpica')).toEqual({
      source: 'jolpica',
      lastSuccessAt: first,
      lastFailureAt: second,
      lastError: 'second error',
      consecutiveFailures: 2,
    });
    expect(await readStatus('openf1')).toMatchObject({ consecutiveFailures: 1 });
  });

  it('starts counting again after a success and keeps the last error', async () => {
    const status = createStatus();
    await status.recordFailure('jolpica', 'error');
    await status.recordFailure('jolpica', 'error');
    now = second;
    await status.recordSuccess('jolpica');

    expect(await readStatus('jolpica')).toEqual({
      source: 'jolpica',
      lastSuccessAt: second,
      lastFailureAt: first,
      lastError: 'error',
      consecutiveFailures: 0,
    });

    await status.recordFailure('jolpica', 'error');
    expect(outages).toEqual([]);
  });

  it('loses no failure when several are recorded at once', async () => {
    const status = createStatus();
    await Promise.all(Array.from({ length: 5 }, () => status.recordFailure('jolpica', 'error')));

    expect(await readStatus('jolpica')).toMatchObject({ consecutiveFailures: 5 });
  });
});

describe('outage', () => {
  it('is reported from the third failure in a row', async () => {
    const status = createStatus();
    for (const error of ['1st', '2nd', '3rd', '4th']) {
      await status.recordFailure('jolpica', error);
    }

    expect(outages).toEqual([
      { source: 'jolpica', consecutiveFailures: 3, lastError: '3rd', at: first },
      { source: 'jolpica', consecutiveFailures: 4, lastError: '4th', at: first },
    ]);
  });

  it('is still recorded when the notifier fails', async () => {
    const failure = new Error('delivery failed');
    const status = createStatus(() => Promise.reject(failure));
    for (const error of ['1st', '2nd', '3rd']) {
      await status.recordFailure('jolpica', error);
    }

    expect(await readStatus('jolpica')).toMatchObject({ consecutiveFailures: 3 });
    expect(loggedErrors).toEqual([{ err: failure, source: 'jolpica' }]);
  });
});

it('logs a database problem instead of failing the caller', async () => {
  const closed = await createTestDatabase();
  await closed.drop();
  const status = createSourceStatus({
    db: closed.db,
    clock: () => now,
    log: {
      info: () => undefined,
      warn: () => undefined,
      error: (fields) => loggedErrors.push(fields),
    },
    notifyOutage: () => Promise.resolve(),
  });

  await status.recordSuccess('jolpica');
  await status.recordFailure('jolpica', 'error');

  expect(loggedErrors).toMatchObject([{ source: 'jolpica' }, { source: 'jolpica' }]);
});
