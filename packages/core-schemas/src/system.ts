import { z } from 'zod';

/** External sources whose health the backend tracks (`data_source` enum, DATA-SOURCES.md). */
export const dataSources = [
  'open_meteo',
  'football_data',
  'jolpica',
  'openf1',
  'telegram',
  'web_push',
] as const;

export const dataSourceSchema = z.enum(dataSources);

/** One row of `data_source_status`; a source appears with its first call. */
export const dataSourceHealthSchema = z.object({
  source: dataSourceSchema,
  /** `null` = never succeeded. */
  lastSuccessAt: z.iso.datetime().nullable(),
  /** `null` = never failed. */
  lastFailureAt: z.iso.datetime().nullable(),
  /** `null` = never failed. Free of secrets and response content by contract of the writer. */
  lastError: z.string().nullable(),
  consecutiveFailures: z.int().nonnegative(),
});

/** A background job run that failed after its last retry. */
export const failedJobSchema = z.object({
  /** pg-boss job id. */
  id: z.uuid(),
  /** Job name from the backend job registry, e.g. `system.heartbeat`. */
  name: z.string(),
  /** Error message of the last attempt, shortened; `null` = pg-boss stored none. */
  error: z.string().nullable(),
  failedAt: z.iso.datetime(),
});

/** The newest run of the server's backup script (`backup_run`). */
export const backupRunSchema = z.object({
  startedAt: z.iso.datetime(),
  /** `null` = still running. */
  finishedAt: z.iso.datetime().nullable(),
  /** `null` = still running. */
  succeeded: z.boolean().nullable(),
  /** `null` = no archive was produced. */
  sizeBytes: z.int().nonnegative().nullable(),
  message: z.string().nullable(),
});

/** `GET /api/system/summary` — everything the System page shows about the server. */
export const systemSummaryResponseSchema = z.object({
  /** In `dataSources` order; a source never called yet is missing. */
  dataSources: z.array(dataSourceHealthSchema),
  failedJobs: z.object({
    /** Failed runs in the last 7 days. */
    total: z.int().nonnegative(),
    /** The newest of them, newest first; at most a fixed number, see `total` for the rest. */
    recent: z.array(failedJobSchema),
  }),
  /** `null` = the backup script never reported a run. */
  lastBackup: backupRunSchema.nullable(),
  /** Git commit the running backend image was built from; `null` = unknown (local run). */
  appVersion: z.string().nullable(),
  databaseSizeBytes: z.int().nonnegative(),
});

export type DataSource = z.infer<typeof dataSourceSchema>;
export type DataSourceHealth = z.infer<typeof dataSourceHealthSchema>;
export type FailedJob = z.infer<typeof failedJobSchema>;
export type BackupRun = z.infer<typeof backupRunSchema>;
export type SystemSummaryResponse = z.infer<typeof systemSummaryResponseSchema>;
