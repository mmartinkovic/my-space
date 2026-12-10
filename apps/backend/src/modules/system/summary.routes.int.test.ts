import { errorResponseSchema, systemSummaryResponseSchema } from '@projectu/core-schemas';
import { PgBoss } from 'pg-boss';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../test/app.ts';
import { createTestDatabase, type TestDatabase } from '../../../test/db.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import { backupRun, dataSourceStatus } from '../../db/schema/index.ts';
import { createJobRunner, type JobLogger } from '../../jobs/boss.ts';
import {
  createSystemSummaryReader,
  failedJobWindowMs,
  jobErrorMaxLength,
  recentFailedJobsLimit,
} from './summary.service.ts';

const databases: TestDatabase[] = [];
const apps: ReturnType<typeof buildTestApp>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

afterAll(async () => {
  await Promise.all(databases.map((database) => database.drop()));
});

/** A fresh database per test: pg-boss creates its schema there, which other tests must not see. */
const freshDatabase = async () => {
  const database = await createTestDatabase();
  databases.push(database);
  return database;
};

const createApp = ({
  database,
  clock = () => new Date(),
  appVersion,
}: {
  readonly database: TestDatabase;
  readonly clock?: () => Date;
  readonly appVersion?: string;
}) => {
  const testSessions = createTestSessions();
  const app = buildTestApp({
    sessions: testSessions.sessions,
    systemSummary: {
      summary: createSystemSummaryReader({ db: database.db, clock, appVersion }),
    },
  });
  apps.push(app);
  const getSummary = (cookie?: string) =>
    app.inject({
      method: 'GET',
      url: '/api/system/summary',
      headers: cookie === undefined ? {} : { cookie },
    });
  return { getSummary, signIn: testSessions.signIn };
};

const readSummary = async (app: ReturnType<typeof createApp>) => {
  const response = await app.getSummary(await app.signIn());
  expect(response.statusCode).toBe(200);
  return systemSummaryResponseSchema.parse(response.json());
};

const silentLog: JobLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** A pg-boss instance that runs no worker, cron or maintenance of its own. */
const withBoss = async (database: TestDatabase, use: (boss: PgBoss) => Promise<void>) => {
  const boss = new PgBoss({
    connectionString: database.url,
    max: 1,
    supervise: false,
    schedule: false,
  });
  await boss.start();
  try {
    await use(boss);
  } finally {
    await boss.stop();
  }
};

describe('GET /api/system/summary', () => {
  it('requires a full session', async () => {
    const app = createApp({ database: await freshDatabase() });

    expect((await app.getSummary()).statusCode).toBe(401);

    const refused = await app.getSummary(await app.signIn('recovery'));
    expect(refused.statusCode).toBe(403);
    expect(errorResponseSchema.parse(refused.json()).error.code).toBe('recovery-session');
  });

  it('answers empty sections before anything ran, also without the pg-boss schema', async () => {
    const { databaseSizeBytes, ...sections } = await readSummary(
      createApp({ database: await freshDatabase() }),
    );

    expect(sections).toEqual({
      dataSources: [],
      failedJobs: { total: 0, recent: [] },
      lastBackup: null,
      appVersion: null,
    });
    expect(databaseSizeBytes).toBeGreaterThan(0);
  });

  it('reports the data sources, the newest backup (not a newer restore drill) and the app version', async () => {
    const database = await freshDatabase();
    await database.db.insert(dataSourceStatus).values([
      {
        source: 'openf1',
        lastSuccessAt: new Date('2026-12-01T08:00:00Z'),
        lastFailureAt: new Date('2026-12-02T08:00:00Z'),
        lastError: 'HTTP 503',
        consecutiveFailures: 4,
      },
      { source: 'open_meteo', lastSuccessAt: new Date('2026-12-02T09:00:00Z') },
    ]);
    await database.db.insert(backupRun).values([
      {
        startedAt: new Date('2026-12-09T01:30:00Z'),
        finishedAt: new Date('2026-12-09T01:31:00Z'),
        succeeded: true,
        sizeBytes: 78_708,
      },
      {
        startedAt: new Date('2026-12-10T01:30:00Z'),
        finishedAt: new Date('2026-12-10T01:30:05Z'),
        succeeded: false,
        message: 'rclone copy failed',
      },
      {
        kind: 'restore_drill',
        startedAt: new Date('2026-12-10T20:00:00Z'),
        finishedAt: new Date('2026-12-10T20:01:00Z'),
        succeeded: true,
        sizeBytes: 79_180,
      },
    ]);

    const summary = await readSummary(createApp({ database, appVersion: '8b5d728' }));

    expect(summary.dataSources).toEqual([
      {
        source: 'open_meteo',
        lastSuccessAt: '2026-12-02T09:00:00.000Z',
        lastFailureAt: null,
        lastError: null,
        consecutiveFailures: 0,
      },
      {
        source: 'openf1',
        lastSuccessAt: '2026-12-01T08:00:00.000Z',
        lastFailureAt: '2026-12-02T08:00:00.000Z',
        lastError: 'HTTP 503',
        consecutiveFailures: 4,
      },
    ]);
    expect(summary.lastBackup).toEqual({
      startedAt: '2026-12-10T01:30:00.000Z',
      finishedAt: '2026-12-10T01:30:05.000Z',
      succeeded: false,
      sizeBytes: null,
      message: 'rclone copy failed',
    });
    expect(summary.appVersion).toBe('8b5d728');
  });

  it('lists a job that failed in the worker with the message of its error', async () => {
    const database = await freshDatabase();
    const runner = createJobRunner({
      connectionString: database.url,
      definitions: [
        {
          name: 'system.cleanup',
          queue: { retryLimit: 0 },
          handler: () => Promise.reject(new Error('cleanup query timed out')),
        },
      ],
      log: silentLog,
      stopTimeoutMs: 1_000,
    });
    await runner.start();
    const app = createApp({ database });
    try {
      await runner.send('system.cleanup');

      await expect
        .poll(async () => (await readSummary(app)).failedJobs.total, { timeout: 15_000 })
        .toBe(1);
    } finally {
      await runner.stop();
    }

    const [job] = (await readSummary(app)).failedJobs.recent;
    expect(job).toMatchObject({ name: 'system.cleanup', error: 'cleanup query timed out' });
    expect(Date.parse(job?.failedAt ?? '')).toBeLessThanOrEqual(Date.now());
  });

  it(`counts failed jobs of the last 7 days but lists only the newest ${String(recentFailedJobsLimit)}`, async () => {
    const database = await freshDatabase();
    const failedCount = recentFailedJobsLimit + 2;
    await withBoss(database, async (boss) => {
      await boss.createQueue('system.cleanup', { retryLimit: 0 });
      await boss.createQueue('weather.refresh', { retryLimit: 1 });
      await boss.insert(
        'system.cleanup',
        Array.from({ length: failedCount }, (_, index) => ({ data: { index } })),
      );
      const failing = await boss.fetch('system.cleanup', { batchSize: failedCount });
      await boss.fail(
        'system.cleanup',
        failing.map(({ id }) => id),
        new Error('x'.repeat(jobErrorMaxLength + 100)),
      );
      // A run with retries left waits for its retry and is not a failure yet.
      await boss.send('weather.refresh');
      const retrying = await boss.fetch('weather.refresh');
      await boss.fail(
        'weather.refresh',
        retrying.map(({ id }) => id),
        new Error('retry me'),
      );
    });

    const summary = await readSummary(createApp({ database }));

    expect(summary.failedJobs.total).toBe(failedCount);
    expect(summary.failedJobs.recent).toHaveLength(recentFailedJobsLimit);
    expect(summary.failedJobs.recent.every(({ name }) => name === 'system.cleanup')).toBe(true);
    expect(summary.failedJobs.recent[0]?.error).toHaveLength(jobErrorMaxLength);
    const failedAt = summary.failedJobs.recent.map(({ failedAt: at }) => Date.parse(at));
    expect(failedAt).toEqual(failedAt.toSorted((a, b) => b - a));

    const weekLater = () => new Date(Date.now() + failedJobWindowMs + 60_000);
    const later = await readSummary(createApp({ database, clock: weekLater }));
    expect(later.failedJobs).toEqual({ total: 0, recent: [] });
  });
});
