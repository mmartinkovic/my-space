import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
} from 'drizzle-orm/pg-core';
import { instant, primaryId } from './columns.ts';
import { backupRunKindEnum, dataSourceEnum } from './enums.ts';

/** Last raw response per provider request, so a failing source can serve its last good data. */
export const apiCache = pgTable(
  'api_cache',
  {
    source: dataSourceEnum().notNull(),
    cacheKey: text().notNull(),
    /** Third-party payload: `unknown` until the integration parses it with its zod schema. */
    payload: jsonb().$type<unknown>().notNull(),
    httpStatus: smallint().notNull(),
    /** NULL = the provider sent no `ETag`. */
    etag: text(),
    fetchedAt: instant().notNull(),
    expiresAt: instant().notNull(),
  },
  (table) => [
    primaryKey({ name: 'api_cache_pkey', columns: [table.source, table.cacheKey] }),
    check('api_cache_expiry_check', sql`${table.expiresAt} >= ${table.fetchedAt}`),
  ],
);

/** Health of each external source; a row appears with the first call to the source. */
export const dataSourceStatus = pgTable(
  'data_source_status',
  {
    source: dataSourceEnum().primaryKey(),
    /** NULL = never succeeded. */
    lastSuccessAt: instant(),
    /** NULL = never failed. */
    lastFailureAt: instant(),
    /** NULL = never failed. */
    lastError: text(),
    consecutiveFailures: integer().notNull().default(0),
  },
  (table) => [check('data_source_status_failures_check', sql`${table.consecutiveFailures} >= 0`)],
);

/** Runs of the server's backup and restore drill scripts, recorded through the backend CLI. */
export const backupRun = pgTable(
  'backup_run',
  {
    id: primaryId(),
    /** Existing rows and callers that omit it are nightly backups. */
    kind: backupRunKindEnum().notNull().default('backup'),
    startedAt: instant().notNull(),
    /** NULL = still running. */
    finishedAt: instant(),
    /** NULL = still running. */
    succeeded: boolean(),
    /** NULL = no archive was produced (running or failed). */
    sizeBytes: bigint({ mode: 'number' }),
    /** NULL = nothing to report. */
    message: text(),
  },
  (table) => [
    check(
      'backup_run_finished_check',
      sql`(${table.finishedAt} IS NULL) = (${table.succeeded} IS NULL)`,
    ),
    check('backup_run_duration_check', sql`${table.finishedAt} >= ${table.startedAt}`),
    check('backup_run_size_check', sql`${table.sizeBytes} >= 0`),
  ],
);
