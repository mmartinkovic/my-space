import { sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { dataSourceStatus } from '../../db/schema/index.ts';
import type { JobLogger } from '../../jobs/boss.ts';

export type DataSource = (typeof dataSourceStatus.$inferSelect)['source'];

/** Failures in a row from which the owner is told about a source (DATA-SOURCES.md "Common rules"). */
const outageThreshold = 3;

export type SourceOutage = {
  readonly source: DataSource;
  readonly consecutiveFailures: number;
  readonly lastError: string;
  readonly at: Date;
};

/**
 * Tells the owner about a failing source. Called for the third failure in a row and for every
 * further one, so the implementation limits how often it really sends (P1-03b: once a day).
 */
export type SourceOutageNotifier = (outage: SourceOutage) => Promise<void>;

/** The notifier until a delivery channel exists: `data_source_status` and the log are the record. */
export const discardSourceOutage: SourceOutageNotifier = () => Promise.resolve();

export type SourceStatusOptions = {
  readonly db: Database;
  readonly clock: () => Date;
  readonly log: JobLogger;
  readonly notifyOutage: SourceOutageNotifier;
};

/** Neither method rejects: a problem with the bookkeeping must not discard a fetched response. */
export type SourceStatus = {
  readonly recordSuccess: (source: DataSource) => Promise<void>;
  /** `error` is shown on the System page: it must contain no secrets and no response content. */
  readonly recordFailure: (source: DataSource, error: string) => Promise<void>;
};

/** Keeps the health of each external source in `data_source_status`. */
export const createSourceStatus = ({
  db,
  clock,
  log,
  notifyOutage,
}: SourceStatusOptions): SourceStatus => {
  const countFailure = async (source: DataSource, lastError: string, at: Date): Promise<number> => {
    const [row] = await db
      .insert(dataSourceStatus)
      .values({ source, lastFailureAt: at, lastError, consecutiveFailures: 1 })
      .onConflictDoUpdate({
        target: dataSourceStatus.source,
        set: {
          lastFailureAt: at,
          lastError,
          consecutiveFailures: sql`${dataSourceStatus.consecutiveFailures} + 1`,
        },
      })
      .returning({ consecutiveFailures: dataSourceStatus.consecutiveFailures });
    if (row === undefined) {
      throw new Error('The data_source_status upsert returned no row');
    }
    return row.consecutiveFailures;
  };

  return {
    recordSuccess: async (source) => {
      const success = { lastSuccessAt: clock(), consecutiveFailures: 0 };
      try {
        await db
          .insert(dataSourceStatus)
          .values({ source, ...success })
          .onConflictDoUpdate({ target: dataSourceStatus.source, set: success });
      } catch (error: unknown) {
        log.error({ err: error, source }, 'data source success could not be recorded');
      }
    },
    recordFailure: async (source, lastError) => {
      const at = clock();
      try {
        const consecutiveFailures = await countFailure(source, lastError, at);
        if (consecutiveFailures >= outageThreshold) {
          await notifyOutage({ source, consecutiveFailures, lastError, at });
        }
      } catch (error: unknown) {
        log.error({ err: error, source }, 'data source failure could not be recorded or reported');
      }
    },
  };
};
