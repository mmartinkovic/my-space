import type { SystemSummaryResponse } from '@projectu/core-schemas';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { backupRun, dataSourceStatus } from '../../db/schema/index.ts';

/** How far back the System page lists failed jobs (features/settings-and-system.md). */
export const failedJobWindowMs = 7 * 24 * 60 * 60 * 1000;

/** Failed jobs listed individually; `failedJobs.total` counts the rest. */
export const recentFailedJobsLimit = 50;

/** Longest job error message returned; the stack trace is never returned. */
export const jobErrorMaxLength = 500;

export type SystemSummaryOptions = {
  readonly db: Database;
  readonly clock: () => Date;
  /** Git commit of the running image (`GIT_SHA`); `undefined` outside a release image. */
  readonly appVersion: string | undefined;
};

/** Collects the System page data; every call reads the current state. */
export type SystemSummaryReader = () => Promise<SystemSummaryResponse>;

const toIso = (instant: Date | null) => instant?.toISOString() ?? null;

/**
 * pg-boss rows, read with SQL because its API cannot filter jobs by state. The integration test
 * runs a real pg-boss, so a change of its `pgboss.job` table shows up there on upgrade.
 */
const failedJobRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  error: z.string().nullable(),
  failed_at: z.iso.datetime(),
  total: z.int().nonnegative(),
});

/** Whether pg-boss has created its schema; a process that never ran the worker has none. */
const hasJobTable = async (db: Database): Promise<boolean> => {
  const { rows } = await db.execute(sql`SELECT to_regclass('pgboss.job') IS NOT NULL AS present`);
  return z.object({ present: z.boolean() }).parse(rows[0]).present;
};

const readFailedJobs = async ({
  db,
  since,
}: {
  readonly db: Database;
  readonly since: Date;
}): Promise<SystemSummaryResponse['failedJobs']> => {
  if (!(await hasJobTable(db))) {
    return { total: 0, recent: [] };
  }
  // A thrown error is stored as `{ name, message, stack }`; an expired run as `{ value: { message } }`.
  // `state = 'failed'` holds only runs without retries left; `completed_on` is when that happened.
  // Raw queries get timestamps as PostgreSQL text, so `failed_at` is formatted as ISO 8601 in UTC.
  const { rows } = await db.execute(sql`
    SELECT
      id,
      name,
      left(coalesce(output ->> 'message', output #>> '{value,message}'), ${jobErrorMaxLength}) AS error,
      to_char(completed_on AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS failed_at,
      count(*) OVER ()::int AS total
    FROM pgboss.job
    WHERE state = 'failed' AND completed_on >= ${since.toISOString()}::timestamptz
    ORDER BY completed_on DESC, id DESC
    LIMIT ${recentFailedJobsLimit}
  `);
  const jobs = z.array(failedJobRowSchema).parse(rows);
  return {
    total: jobs[0]?.total ?? 0,
    recent: jobs.map(({ id, name, error, failed_at: failedAt }) => ({ id, name, error, failedAt })),
  };
};

const readDataSources = async (db: Database): Promise<SystemSummaryResponse['dataSources']> => {
  const rows = await db.select().from(dataSourceStatus).orderBy(asc(dataSourceStatus.source));
  return rows.map((row) => ({
    source: row.source,
    lastSuccessAt: toIso(row.lastSuccessAt),
    lastFailureAt: toIso(row.lastFailureAt),
    lastError: row.lastError,
    consecutiveFailures: row.consecutiveFailures,
  }));
};

/** Only nightly backups: a newer restore drill must not hide a failed backup. */
const readLastBackup = async (db: Database): Promise<SystemSummaryResponse['lastBackup']> => {
  const [row] = await db
    .select()
    .from(backupRun)
    .where(eq(backupRun.kind, 'backup'))
    .orderBy(desc(backupRun.startedAt), desc(backupRun.id))
    .limit(1);
  if (row === undefined) {
    return null;
  }
  return {
    startedAt: row.startedAt.toISOString(),
    finishedAt: toIso(row.finishedAt),
    succeeded: row.succeeded,
    sizeBytes: row.sizeBytes,
    message: row.message,
  };
};

/** `pg_database_size` is a `bigint`, which node-postgres returns as a string. */
const databaseSizeRowSchema = z.object({
  size: z.string().regex(/^\d+$/).transform(Number),
});

const readDatabaseSize = async (db: Database): Promise<number> => {
  const { rows } = await db.execute(sql`SELECT pg_database_size(current_database()) AS size`);
  return databaseSizeRowSchema.parse(rows[0]).size;
};

export const createSystemSummaryReader =
  ({ db, clock, appVersion }: SystemSummaryOptions): SystemSummaryReader =>
  async () => {
    const since = new Date(clock().getTime() - failedJobWindowMs);
    const [dataSources, failedJobs, lastBackup, databaseSizeBytes] = await Promise.all([
      readDataSources(db),
      readFailedJobs({ db, since }),
      readLastBackup(db),
      readDatabaseSize(db),
    ]);
    return {
      dataSources,
      failedJobs,
      lastBackup,
      appVersion: appVersion ?? null,
      databaseSizeBytes,
    };
  };
