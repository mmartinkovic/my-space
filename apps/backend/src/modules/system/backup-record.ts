import { parseArgs } from 'node:util';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { backupRun, backupRunKindEnum } from '../../db/schema/index.ts';
import { storeBackupFailureAlert } from '../notifications/system.ts';

/** Longer messages are cut: the System page shows a short summary, the journal has the details. */
export const backupMessageMaxLength = 1000;

const decimalSize = z
  .string()
  .regex(/^\d+$/, 'must be a whole number of bytes')
  .transform(Number)
  .pipe(z.number().int().max(Number.MAX_SAFE_INTEGER));

const message = z
  .string()
  .trim()
  .min(1, 'must not be empty')
  .transform((text) => text.slice(0, backupMessageMaxLength));

const startedAt = z.iso.datetime({ offset: true }).transform((text) => new Date(text));

/** Optional, so the installed `ops/backup.sh`, which does not pass it, keeps recording backups. */
const kind = z.enum(backupRunKindEnum.enumValues).default('backup');

const backupRecordArgsSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('success'),
    kind,
    startedAt,
    sizeBytes: decimalSize,
    message: message.optional(),
  }),
  z.object({
    outcome: z.literal('failure'),
    kind,
    startedAt,
    sizeBytes: z.undefined({ error: 'a failed run produced no archive' }).optional(),
    message,
  }),
]);

/** One finished run of `ops/backup.sh` or `ops/restore-test.sh`, as passed to `backup:record`. */
export type BackupRunReport = z.infer<typeof backupRecordArgsSchema>;

export type BackupRecordArgsResult =
  | { readonly ok: true; readonly report: BackupRunReport }
  | { readonly ok: false; readonly error: string };

export const backupRecordUsage =
  'backup:record [--kind backup|restore_drill] --started-at <ISO 8601> --outcome success --size-bytes <n> [--message <text>]\n' +
  '              [--kind backup|restore_drill] --started-at <ISO 8601> --outcome failure --message <text>';

const formatIssues = (error: z.ZodError): string =>
  error.issues
    .map((issue) => {
      const [option] = issue.path;
      return typeof option === 'string'
        ? `--${option.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}: ${issue.message}`
        : issue.message;
    })
    .join('; ');

/** Parses the `backup:record` options (everything after the command name). */
export const parseBackupRecordArgs = (args: readonly string[]): BackupRecordArgsResult => {
  let values: Record<string, string | undefined>;
  try {
    ({ values } = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: false,
      options: {
        kind: { type: 'string' },
        'started-at': { type: 'string' },
        outcome: { type: 'string' },
        'size-bytes': { type: 'string' },
        message: { type: 'string' },
      },
    }));
  } catch (error: unknown) {
    // parseArgs throws a TypeError naming the unknown option or the missing value.
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  const parsed = backupRecordArgsSchema.safeParse({
    outcome: values.outcome,
    kind: values.kind,
    startedAt: values['started-at'],
    sizeBytes: values['size-bytes'],
    message: values.message,
  });
  return parsed.success
    ? { ok: true, report: parsed.data }
    : { ok: false, error: formatIssues(parsed.error) };
};

/**
 * Stores a finished backup or restore drill run (finished `now`); returns the new row's id. A
 * failed backup also alerts the owner; a failed drill does not, because the owner runs it by hand.
 */
export const recordBackupRun = async ({
  db,
  report,
  now,
}: {
  readonly db: Database;
  readonly report: BackupRunReport;
  readonly now: Date;
}): Promise<string> => {
  if (report.startedAt > now) {
    throw new Error(
      `the run cannot start (${report.startedAt.toISOString()}) after it finished (${now.toISOString()})`,
    );
  }
  return db.transaction(async (transaction) => {
    const [row] = await transaction
      .insert(backupRun)
      .values({
        kind: report.kind,
        startedAt: report.startedAt,
        finishedAt: now,
        succeeded: report.outcome === 'success',
        sizeBytes: report.outcome === 'success' ? report.sizeBytes : null,
        message: report.message ?? null,
      })
      .returning({ id: backupRun.id });
    if (row === undefined) {
      throw new Error('backup_run insert returned no row');
    }
    if (report.kind === 'backup' && report.outcome === 'failure') {
      await storeBackupFailureAlert({ db: transaction, at: now });
    }
    return row.id;
  });
};
