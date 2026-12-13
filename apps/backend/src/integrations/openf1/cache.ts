import { and, eq, gt } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { apiCache } from '../../db/schema/index.ts';
import type { JobLogger } from '../../jobs/boss.ts';

/** `expires_at` is NOT NULL, so entries that never expire get a date that never comes. */
export const neverExpires = new Date('9999-12-31T00:00:00Z');

/**
 * How long after the scheduled end a session's data is taken as final. Sessions run past it (a
 * stopped race up to 1 h longer, plus delays) and an entry written too early would stay incomplete
 * for good.
 */
export const sessionFinalAfterMs = 3 * 60 * 60 * 1_000;

export type CacheWrite = {
  readonly cacheKey: string;
  readonly payload: readonly unknown[];
  /** Scheduled end of the session the payload belongs to. */
  readonly sessionEndsAt: Date;
};

/** Neither method rejects: a problem with the cache must not discard or block a response. */
export type OpenF1Cache = {
  /** The stored payload, to be parsed like a response; `undefined` when there is none. */
  readonly read: (cacheKey: string) => Promise<unknown>;
  /** Stores the payload for good; does nothing while it is empty or may still change. */
  readonly write: (entry: CacheWrite) => Promise<void>;
};

export type OpenF1CacheOptions = {
  readonly db: Database;
  readonly clock: () => Date;
  readonly log: JobLogger;
};

/** Keeps OpenF1's data of past sessions in `api_cache`: it no longer changes (DATA-SOURCES.md §4). */
export const createOpenF1Cache = ({ db, clock, log }: OpenF1CacheOptions): OpenF1Cache => ({
  read: async (cacheKey) => {
    try {
      const [entry] = await db
        .select({ payload: apiCache.payload })
        .from(apiCache)
        .where(
          and(
            eq(apiCache.source, 'openf1'),
            eq(apiCache.cacheKey, cacheKey),
            gt(apiCache.expiresAt, clock()),
          ),
        );
      return entry?.payload;
    } catch (error: unknown) {
      log.error({ err: error, cacheKey }, 'OpenF1 cache could not be read');
      return undefined;
    }
  },
  write: async ({ cacheKey, payload, sessionEndsAt }) => {
    const fetchedAt = clock();
    const isFinal = fetchedAt.getTime() >= sessionEndsAt.getTime() + sessionFinalAfterMs;
    if (payload.length === 0 || !isFinal) {
      return;
    }
    const entry = { payload, httpStatus: 200, fetchedAt, expiresAt: neverExpires };
    try {
      await db
        .insert(apiCache)
        .values({ source: 'openf1', cacheKey, ...entry })
        .onConflictDoUpdate({ target: [apiCache.source, apiCache.cacheKey], set: entry });
    } catch (error: unknown) {
      log.error({ err: error, cacheKey }, 'OpenF1 data could not be cached');
    }
  },
});
