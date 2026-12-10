import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { backupRun } from '../../db/schema/index.ts';
import { recordBackupRun } from './backup-record.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

const startedAt = new Date('2026-03-01T01:30:00Z');
const now = new Date('2026-03-01T01:34:00Z');

const findRun = async (id: string) => {
  const [row] = await db.select().from(backupRun).where(eq(backupRun.id, id));
  return row;
};

describe('recordBackupRun', () => {
  it('stores a successful run as finished now, with its size', async () => {
    const id = await recordBackupRun({
      db,
      report: { outcome: 'success', kind: 'backup', startedAt, sizeBytes: 5_000_000_000 },
      now,
    });

    expect(await findRun(id)).toEqual({
      id,
      kind: 'backup',
      startedAt,
      finishedAt: now,
      succeeded: true,
      sizeBytes: 5_000_000_000,
      message: null,
    });
  });

  it('stores a failed run with its message and no size', async () => {
    const id = await recordBackupRun({
      db,
      report: {
        outcome: 'failure',
        kind: 'backup',
        startedAt,
        message: 'rclone copy failed (exit 1)',
      },
      now,
    });

    expect(await findRun(id)).toEqual({
      id,
      kind: 'backup',
      startedAt,
      finishedAt: now,
      succeeded: false,
      sizeBytes: null,
      message: 'rclone copy failed (exit 1)',
    });
  });

  it('stores a restore drill with its kind', async () => {
    const id = await recordBackupRun({
      db,
      report: {
        outcome: 'success',
        kind: 'restore_drill',
        startedAt,
        sizeBytes: 78_708,
        message: 'db-20260301-0230.dump.age',
      },
      now,
    });

    expect(await findRun(id)).toMatchObject({ kind: 'restore_drill', succeeded: true });
  });

  it('refuses a run that started after now and stores nothing', async () => {
    const before = await db.$count(backupRun);

    await expect(
      recordBackupRun({
        db,
        report: {
          outcome: 'failure',
          kind: 'backup',
          startedAt: new Date(now.getTime() + 1000),
          message: 'x',
        },
        now,
      }),
    ).rejects.toThrow('cannot start');
    expect(await db.$count(backupRun)).toBe(before);
  });
});
