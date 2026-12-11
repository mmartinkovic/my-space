import type { FetchJson, IntegrationResult } from '../http/fetch-json.ts';
import { createLimiter, type Limiter } from '../http/limiter.ts';
import { mapSeasonSchedule, type ScheduledWeekend } from './mapper.ts';
import { seasonScheduleSchema } from './schemas.ts';

export const jolpicaBaseUrl = new URL('https://api.jolpi.ca/ergast/f1/');

/** The largest page Jolpica serves; a season has far fewer races. */
const maxPageSize = 100;

/**
 * Below Jolpica's 4 req/s burst and 500 req/h (DATA-SOURCES.md §3): at most 2 requests in any
 * second and 20 + 360 = 380 in any hour. Create one and share it between all Jolpica calls.
 */
export const createJolpicaLimiter = (): Limiter =>
  createLimiter([
    { burst: 1, intervalMs: 1_000 },
    { burst: 20, intervalMs: 10_000 },
  ]);

export type SeasonScheduleRequest = {
  readonly season: number;
  readonly signal?: AbortSignal;
};

export type JolpicaClient = {
  /** Race weekends of a season with their sessions; empty while the calendar is unpublished. */
  readonly fetchSeasonSchedule: (
    request: SeasonScheduleRequest,
  ) => Promise<IntegrationResult<readonly ScheduledWeekend[]>>;
};

export type JolpicaClientOptions = {
  readonly fetchJson: FetchJson;
  readonly limiter: Limiter;
  /** Tests point this at a local server. */
  readonly baseUrl?: URL;
};

export const createJolpicaClient = ({
  fetchJson,
  limiter,
  baseUrl = jolpicaBaseUrl,
}: JolpicaClientOptions): JolpicaClient => ({
  fetchSeasonSchedule: async ({ season, signal }) => {
    if (!Number.isInteger(season) || season < 1950 || season > 9999) {
      throw new RangeError(`Invalid F1 season: ${String(season)}`);
    }
    const url = new URL(`${String(season)}/races/`, baseUrl);
    url.searchParams.set('limit', String(maxPageSize));
    const result = await fetchJson({
      source: 'jolpica',
      url,
      schema: seasonScheduleSchema,
      limiter,
      ...(signal !== undefined && { signal }),
    });
    return result.ok ? { ok: true, data: mapSeasonSchedule(result.data) } : result;
  },
});
