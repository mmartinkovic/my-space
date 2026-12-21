import { and, eq, like, notInArray, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { apiCache } from '../../db/schema/index.ts';
import { mapForecast, type WeatherForecast } from '../../integrations/open-meteo/mapper.ts';
import { forecastSchema, type OpenMeteoForecast } from '../../integrations/open-meteo/schemas.ts';
import type { JobLogger } from '../../jobs/boss.ts';

/** When a forecast is due for its next refresh (ARCHITECTURE.md §7). */
const forecastTtlMs = 30 * 60 * 1_000;

const keyPrefix = 'forecast:';
/** By id, not by coordinates: keys appear in logs. */
const cacheKeyOf = (locationId: string): string => `${keyPrefix}${locationId}`;

export type LocationForecast = {
  readonly locationId: string;
  readonly forecast: OpenMeteoForecast;
};

export type StoredForecast = {
  readonly fetchedAt: Date;
  readonly forecast: WeatherForecast;
};

export type ForecastRepository = {
  /** Stores the forecasts of all locations and drops those of locations that are not among them. */
  readonly replaceAll: (update: {
    readonly forecasts: readonly LocationForecast[];
    readonly fetchedAt: Date;
  }) => Promise<void>;
  /**
   * The last forecast of each location by its id, however old it is. A location without one has not
   * been refreshed yet.
   */
  readonly readAll: () => Promise<ReadonlyMap<string, StoredForecast>>;
};

export type ForecastRepositoryOptions = {
  readonly db: Database;
  readonly log: JobLogger;
};

/** The forecasts in `api_cache`, one entry per location, so reordering locations changes nothing. */
export const createForecastRepository = ({
  db,
  log,
}: ForecastRepositoryOptions): ForecastRepository => {
  const isForecast = and(
    eq(apiCache.source, 'open_meteo'),
    like(apiCache.cacheKey, `${keyPrefix}%`),
  );

  return {
    replaceAll: async ({ forecasts, fetchedAt }) => {
      const expiresAt = new Date(fetchedAt.getTime() + forecastTtlMs);
      const entries = forecasts.map(({ locationId, forecast }) => ({
        source: 'open_meteo' as const,
        cacheKey: cacheKeyOf(locationId),
        payload: forecast,
        httpStatus: 200,
        fetchedAt,
        expiresAt,
      }));
      await db.transaction(async (tx) => {
        const keys = entries.map(({ cacheKey }) => cacheKey);
        await tx.delete(apiCache).where(and(isForecast, notInArray(apiCache.cacheKey, keys)));
        if (entries.length === 0) {
          return;
        }
        await tx
          .insert(apiCache)
          .values(entries)
          .onConflictDoUpdate({
            target: [apiCache.source, apiCache.cacheKey],
            set: {
              payload: sql`excluded.payload`,
              httpStatus: sql`excluded.http_status`,
              fetchedAt: sql`excluded.fetched_at`,
              expiresAt: sql`excluded.expires_at`,
            },
          });
      });
    },
    readAll: async () => {
      const entries = await db
        .select({
          cacheKey: apiCache.cacheKey,
          payload: apiCache.payload,
          fetchedAt: apiCache.fetchedAt,
        })
        .from(apiCache)
        .where(isForecast);
      const stored = new Map<string, StoredForecast>();
      for (const { cacheKey, payload, fetchedAt } of entries) {
        const parsed = forecastSchema.safeParse(payload);
        if (parsed.success) {
          const forecast = mapForecast(parsed.data);
          stored.set(cacheKey.slice(keyPrefix.length), { fetchedAt, forecast });
        } else {
          // Written by an older version of the app; the next refresh replaces it.
          log.warn({ cacheKey }, 'stored forecast is unreadable');
        }
      }
      return stored;
    },
  };
};
