import type { QueueOptions } from 'pg-boss';

/** Every background job of the backend (ARCHITECTURE.md §4 job table). */
export const jobNames = [
  'football.sync-teams',
  'football.sync-fixtures',
  'football.sync-standings',
  'football.poll-live',
  'f1.sync-schedule',
  'f1.poll-results',
  'weather.refresh',
  'notifications.dispatch',
  'system.cleanup',
  'system.heartbeat',
] as const;

export type JobName = (typeof jobNames)[number];

/** What a handler gets for one job run. `data` is `unknown` until the handler parses it with zod. */
export type JobContext = {
  readonly jobId: string;
  readonly data: unknown;
  /** Aborted when the job expires or the worker stops. */
  readonly signal: AbortSignal;
};

/** Retry and expiry settings of a job's queue; pg-boss applies them to every job of the queue. */
export type JobQueueOptions = Pick<
  QueueOptions,
  'retryLimit' | 'retryDelay' | 'retryBackoff' | 'expireInSeconds'
>;

export type JobDefinition = {
  readonly name: JobName;
  /** Cron expression evaluated in UTC (ADR 0004); local-time rules never become a cron. */
  readonly cronUtc?: string;
  readonly queue?: JobQueueOptions;
  /** Throwing fails the run; pg-boss retries it per the queue options. */
  readonly handler: (context: JobContext) => Promise<void>;
};

/**
 * Defaults for every queue: 3 retries with exponential backoff from 30 s (pg-boss doubles the delay
 * with jitter, so the last retry comes within a few minutes; no cap needed).
 */
export const defaultQueueOptions = {
  retryLimit: 3,
  retryDelay: 30,
  retryBackoff: true,
} as const satisfies JobQueueOptions;

/** Checks the definitions once at startup; a job name registered twice is a programming error. */
export const createJobRegistry = (
  definitions: readonly JobDefinition[],
): readonly JobDefinition[] => {
  const seen = new Set<JobName>();
  for (const { name } of definitions) {
    if (seen.has(name)) {
      throw new Error(`Job "${name}" is registered more than once`);
    }
    seen.add(name);
  }
  return definitions;
};
