import { PgBoss, type Job } from 'pg-boss';
import {
  createJobRegistry,
  defaultQueueOptions,
  type JobDefinition,
  type JobName,
} from './registry.ts';

/** The subset of the Fastify/pino logger the worker uses. */
export type JobLogger = {
  readonly info: (fields: object, message: string) => void;
  readonly warn: (fields: object, message: string) => void;
  readonly error: (fields: object, message: string) => void;
};

export type JobRunnerOptions = {
  readonly connectionString: string;
  readonly definitions: readonly JobDefinition[];
  readonly log: JobLogger;
  /** How long `stop()` waits for running handlers before failing them (ms, pg-boss minimum 1000). */
  readonly stopTimeoutMs: number;
};

/**
 * pg-boss keeps its own pool (schema `pgboss`, created and migrated by pg-boss on start). Small on
 * the 2 GB server: workers poll, LISTEN/NOTIFY is off, so no connection is held for listening.
 */
const bossPoolSize = 3;

const runJob = async ({
  definition,
  job,
  log,
}: {
  readonly definition: JobDefinition;
  readonly job: Job<unknown>;
  readonly log: JobLogger;
}): Promise<void> => {
  const fields = { job: definition.name, jobId: job.id, attempt: job.retryCount + 1 };
  const startedAt = performance.now();
  try {
    await definition.handler({ jobId: job.id, data: job.data, signal: job.signal });
    log.info({ ...fields, durationMs: Math.round(performance.now() - startedAt) }, 'job completed');
  } catch (error: unknown) {
    log.error(
      { ...fields, durationMs: Math.round(performance.now() - startedAt), err: error },
      'job failed',
    );
    throw error;
  }
};

const registerJob = async ({
  boss,
  definition,
  log,
}: {
  readonly boss: PgBoss;
  readonly definition: JobDefinition;
  readonly log: JobLogger;
}): Promise<void> => {
  const queueOptions = { ...defaultQueueOptions, ...definition.queue };
  await boss.createQueue(definition.name, queueOptions);
  // createQueue leaves an existing queue untouched; this applies options changed since then.
  await boss.updateQueue(definition.name, queueOptions);
  if (definition.cronUtc !== undefined) {
    await boss.schedule(definition.name, definition.cronUtc, null, { tz: 'UTC' });
  }
  await boss.work<unknown>(definition.name, async (jobs) => {
    for (const job of jobs) {
      await runJob({ definition, job, log });
    }
  });
};

/** Removes schedules of jobs that no longer have a cron, so a dropped schedule stops firing. */
const removeStaleSchedules = async ({
  boss,
  definitions,
  log,
}: {
  readonly boss: PgBoss;
  readonly definitions: readonly JobDefinition[];
  readonly log: JobLogger;
}): Promise<void> => {
  const scheduled = new Set<string>(
    definitions.filter((definition) => definition.cronUtc !== undefined).map(({ name }) => name),
  );
  for (const schedule of await boss.getSchedules()) {
    if (!scheduled.has(schedule.name)) {
      await boss.unschedule(schedule.name, schedule.key);
      log.info({ job: schedule.name, cron: schedule.cron }, 'removed stale job schedule');
    }
  }
};

/**
 * The background worker (ADR 0004): starts pg-boss, creates a queue per job, keeps the cron
 * schedules in sync with the registry and runs the handlers. Only the `worker` role starts it.
 */
export const createJobRunner = ({
  connectionString,
  definitions,
  log,
  stopTimeoutMs,
}: JobRunnerOptions) => {
  const registry = createJobRegistry(definitions);
  const boss = new PgBoss({
    connectionString,
    max: bossPoolSize,
    application_name: 'projectu-worker',
  });
  boss.on('error', (error) => {
    log.error({ err: error }, 'pg-boss error');
  });
  boss.on('warning', (warning) => {
    log.warn({ warning }, 'pg-boss warning');
  });

  return {
    start: async (): Promise<void> => {
      await boss.start();
      await removeStaleSchedules({ boss, definitions: registry, log });
      for (const definition of registry) {
        await registerJob({ boss, definition, log });
      }
      log.info({ jobs: registry.map(({ name }) => name) }, 'job worker started');
    },
    /** Enqueues a one-off run (e.g. a sync triggered by another job). */
    send: async (name: JobName, data: object | null = null): Promise<void> => {
      await boss.send(name, data);
    },
    /** Waits up to `stopTimeoutMs` for running handlers, then closes the pg-boss pool. */
    stop: (): Promise<void> => boss.stop({ graceful: true, timeout: stopTimeoutMs }),
  };
};

export type JobRunner = ReturnType<typeof createJobRunner>;
