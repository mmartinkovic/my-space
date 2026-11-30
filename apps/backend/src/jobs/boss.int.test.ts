import { PgBoss } from 'pg-boss';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../test/db.ts';
import { createJobRunner, type JobLogger } from './boss.ts';
import type { JobContext, JobDefinition } from './registry.ts';

const database = await createTestDatabase();

afterAll(async () => {
  await database.drop();
});

type LogEntry = {
  readonly level: 'info' | 'warn' | 'error';
  readonly fields: object;
  readonly message: string;
};

const createRecordingLogger = () => {
  const entries: LogEntry[] = [];
  const log: JobLogger = {
    info: (fields, message) => entries.push({ level: 'info', fields, message }),
    warn: (fields, message) => entries.push({ level: 'warn', fields, message }),
    error: (fields, message) => entries.push({ level: 'error', fields, message }),
  };
  return { log, entries };
};

/** Starts a runner, runs `use`, and always stops it so no worker outlives its test. */
const withRunner = async (
  definitions: readonly JobDefinition[],
  use: (runner: ReturnType<typeof createJobRunner>) => Promise<void>,
  log: JobLogger = createRecordingLogger().log,
): Promise<void> => {
  const runner = createJobRunner({
    connectionString: database.url,
    definitions,
    log,
    stopTimeoutMs: 1_000,
  });
  await runner.start();
  try {
    await use(runner);
  } finally {
    await runner.stop();
  }
};

/** Reads the stored schedules through a separate pg-boss instance that runs nothing itself. */
const storedSchedules = async () => {
  const inspector = new PgBoss({
    connectionString: database.url,
    max: 1,
    supervise: false,
    schedule: false,
  });
  await inspector.start();
  try {
    const schedules = await inspector.getSchedules();
    return schedules.map(({ name, cron, timezone }) => ({ name, cron, timezone }));
  } finally {
    await inspector.stop();
  }
};

describe('job runner', () => {
  it('executes a registered job with its data', async () => {
    const executed = Promise.withResolvers<JobContext>();
    const { log, entries } = createRecordingLogger();

    await withRunner(
      [
        {
          name: 'system.heartbeat',
          handler: (context) => {
            executed.resolve(context);
            return Promise.resolve();
          },
        },
      ],
      async (runner) => {
        await runner.send('system.heartbeat', { probe: 1 });
        const context = await executed.promise;

        expect(context.data).toEqual({ probe: 1 });
        await expect.poll(() => entries.map(({ message }) => message)).toContain('job completed');
      },
      log,
    );
  });

  it('logs a failed run and retries it per the queue options', async () => {
    const { log, entries } = createRecordingLogger();
    const attempts: number[] = [];
    const succeeded = Promise.withResolvers<undefined>();

    await withRunner(
      [
        {
          name: 'system.cleanup',
          queue: { retryLimit: 1, retryDelay: 1, retryBackoff: false },
          handler: () => {
            attempts.push(attempts.length + 1);
            if (attempts.length === 1) {
              return Promise.reject(new Error('first attempt fails'));
            }
            succeeded.resolve(undefined);
            return Promise.resolve();
          },
        },
      ],
      async (runner) => {
        await runner.send('system.cleanup');
        await succeeded.promise;

        expect(attempts).toEqual([1, 2]);
        const failure = entries.find(({ message }) => message === 'job failed');
        expect(failure?.level).toBe('error');
        expect(failure?.fields).toMatchObject({
          job: 'system.cleanup',
          attempt: 1,
          err: { message: 'first attempt fails' },
        });
      },
      log,
    );
  });

  it('stores cron schedules in UTC and removes schedules dropped from the registry', async () => {
    const noop = () => Promise.resolve();

    await withRunner([{ name: 'system.cleanup', cronUtc: '0 3 * * *', handler: noop }], () =>
      Promise.resolve(),
    );
    expect(await storedSchedules()).toEqual([
      { name: 'system.cleanup', cron: '0 3 * * *', timezone: 'UTC' },
    ]);

    await withRunner([{ name: 'system.cleanup', handler: noop }], () => Promise.resolve());
    expect(await storedSchedules()).toEqual([]);
  });
});
