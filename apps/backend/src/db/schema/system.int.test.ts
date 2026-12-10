import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { apiCache, backupRun, dataSourceStatus } from './system.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

const at = new Date('2026-03-01T12:00:00Z');
const before = new Date(at.getTime() - 1);
const after = new Date(at.getTime() + 1);

describe('api_cache', () => {
  const entry = {
    source: 'open_meteo',
    cacheKey: 'forecast',
    payload: { daily: [1, 2] },
    httpStatus: 200,
    fetchedAt: at,
    expiresAt: at,
  } as const satisfies typeof apiCache.$inferInsert;

  it('keeps one entry per source and key', async () => {
    await db.insert(apiCache).values(entry);
    await db.insert(apiCache).values({ ...entry, source: 'jolpica' });

    await expectViolation(db.insert(apiCache).values(entry), 'api_cache_pkey');
  });

  it('rejects an entry that expires before it was fetched', async () => {
    await expectViolation(
      db.insert(apiCache).values({ ...entry, cacheKey: 'expired', expiresAt: before }),
      'api_cache_expiry_check',
    );
  });
});

describe('data_source_status', () => {
  it('starts without failures', async () => {
    const [row] = await db.insert(dataSourceStatus).values({ source: 'openf1' }).returning();

    expect(row).toEqual({
      source: 'openf1',
      lastSuccessAt: null,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
    });
  });

  it('rejects a negative failure count', async () => {
    await expectViolation(
      db.insert(dataSourceStatus).values({ source: 'telegram', consecutiveFailures: -1 }),
      'data_source_status_failures_check',
    );
  });
});

describe('backup_run', () => {
  type NewBackupRun = typeof backupRun.$inferInsert;

  it.each<[string, NewBackupRun]>([
    ['a running backup', { startedAt: at }],
    [
      'a successful backup',
      { startedAt: at, finishedAt: after, succeeded: true, sizeBytes: 5_000_000_000 },
    ],
    [
      'a failed backup',
      { startedAt: at, finishedAt: at, succeeded: false, message: 'upload failed' },
    ],
  ])('accepts %s', async (_case, run) => {
    const [row] = await db.insert(backupRun).values(run).returning();

    expect(row).toMatchObject(run);
  });

  it('treats a run without a kind as a backup', async () => {
    const [row] = await db.insert(backupRun).values({ startedAt: at }).returning();

    expect(row?.kind).toBe('backup');
  });

  it.each<[string, NewBackupRun, string]>([
    [
      'a finish time without an outcome',
      { startedAt: at, finishedAt: after },
      'backup_run_finished_check',
    ],
    [
      'an outcome without a finish time',
      { startedAt: at, succeeded: true },
      'backup_run_finished_check',
    ],
    [
      'a finish before the start',
      { startedAt: at, finishedAt: before, succeeded: true },
      'backup_run_duration_check',
    ],
    [
      'a negative size',
      { startedAt: at, finishedAt: after, succeeded: true, sizeBytes: -1 },
      'backup_run_size_check',
    ],
  ])('rejects %s', async (_case, run, constraint) => {
    await expectViolation(db.insert(backupRun).values(run), constraint);
  });
});
