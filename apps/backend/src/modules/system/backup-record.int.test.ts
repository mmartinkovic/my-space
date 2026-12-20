import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { appSettings, backupRun, notification } from '../../db/schema/index.ts';
import { type BackupRunReport, recordBackupRun } from './backup-record.ts';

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

beforeEach(async () => {
  await db.delete(notification);
  await db.delete(backupRun);
  await db.update(appSettings).set({ timezone: 'Europe/Bratislava' });
});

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

describe('alert on a failed backup', () => {
  const failedBackup: BackupRunReport = {
    outcome: 'failure',
    kind: 'backup',
    startedAt,
    message: 'backup failed during upload (exit 1)',
  };
  const storedNotifications = () =>
    db.select().from(notification).orderBy(asc(notification.dedupeKey));

  it('creates one notification, due at once for 24 hours', async () => {
    await recordBackupRun({ db, report: failedBackup, now });

    expect(await storedNotifications()).toMatchObject([
      {
        type: 'system',
        dedupeKey: 'system:backup:2026-03-01',
        status: 'pending',
        params: { reason: 'backup_failed' },
        scheduledFor: now,
        expiresAt: new Date('2026-03-02T01:34:00Z'),
        createdAt: now,
      },
    ]);
  });

  it('records a second failure on the same day without another notification', async () => {
    await recordBackupRun({ db, report: failedBackup, now });
    const first = await storedNotifications();

    await recordBackupRun({ db, report: failedBackup, now: new Date('2026-03-01T22:59:00Z') });

    expect(await storedNotifications()).toEqual(first);
    expect(await db.$count(backupRun)).toBe(2);
  });

  it('creates a new one on the next local day, which starts before the UTC day', async () => {
    await recordBackupRun({ db, report: failedBackup, now });

    await recordBackupRun({ db, report: failedBackup, now: new Date('2026-03-01T23:00:00Z') });

    expect((await storedNotifications()).map(({ dedupeKey }) => dedupeKey)).toEqual([
      'system:backup:2026-03-01',
      'system:backup:2026-03-02',
    ]);
  });

  it.each<[string, BackupRunReport]>([
    ['a successful backup', { outcome: 'success', kind: 'backup', startedAt, sizeBytes: 1 }],
    [
      'a successful restore drill',
      { outcome: 'success', kind: 'restore_drill', startedAt, sizeBytes: 1 },
    ],
    ['a failed restore drill', { ...failedBackup, kind: 'restore_drill' }],
  ])('creates none for %s', async (_case, report) => {
    await recordBackupRun({ db, report, now });

    expect(await storedNotifications()).toEqual([]);
    expect(await db.$count(backupRun)).toBe(1);
  });

  it('records no run when the alert cannot be stored', async () => {
    await db.update(appSettings).set({ timezone: 'Not/AZone' });

    await expect(recordBackupRun({ db, report: failedBackup, now })).rejects.toThrow();

    expect(await db.$count(backupRun)).toBe(0);
    expect(await storedNotifications()).toEqual([]);
  });
});
