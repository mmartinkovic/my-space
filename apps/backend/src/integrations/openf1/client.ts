import type { z } from 'zod';
import type { FetchJson, IntegrationResult } from '../http/fetch-json.ts';
import { createLimiter, type Limiter } from '../http/limiter.ts';
import type { OpenF1Cache } from './cache.ts';
import {
  mapDrivers,
  mapLaps,
  mapLocations,
  mapSessionResult,
  mapSessions,
  mapStints,
  type OpenF1Driver,
  type OpenF1Lap,
  type OpenF1Location,
  type OpenF1ResultRow,
  type OpenF1Session,
  type OpenF1Stint,
} from './mapper.ts';
import {
  driversSchema,
  lapsSchema,
  locationsSchema,
  noResultsSchema,
  sessionResultSchema,
  sessionsSchema,
  stintsSchema,
} from './schemas.ts';

export const openF1BaseUrl = new URL('https://api.openf1.org/v1/');

/** The first season OpenF1 serves without a key (DATA-SOURCES.md §4). */
const firstFreeSeason = 2023;

/** Far longer than any clean lap. One car gives ≈ 28 KB per minute, a whole session ≈ 49 MB. */
const maxLocationWindowMs = 10 * 60 * 1_000;

/**
 * Below OpenF1's free 3 req/s and 30 req/min (DATA-SOURCES.md §4): at most 2 requests in any
 * second and 3 + 21 = 24 in any minute. Create one and share it between all OpenF1 calls.
 */
export const createOpenF1Limiter = (): Limiter =>
  createLimiter([
    { burst: 1, intervalMs: 1_000 },
    { burst: 3, intervalMs: 2_750 },
  ]);

export type SessionsRequest = {
  readonly year: number;
  readonly signal?: AbortSignal;
};

export type SessionResultRequest = {
  readonly sessionKey: number;
  readonly signal?: AbortSignal;
};

/** Data of one session; its scheduled end decides whether the answer is final and cached. */
export type SessionDataRequest = {
  readonly session: Pick<OpenF1Session, 'sessionKey' | 'endsAt'>;
  readonly signal?: AbortSignal;
};

export type DriverDataRequest = SessionDataRequest & {
  readonly driverNumber: number;
};

export type LocationRequest = DriverDataRequest & {
  /** Both ends included; at most 10 minutes apart. */
  readonly from: Date;
  readonly to: Date;
};

/** Laps, stints, drivers and locations are cached for good once the session's data is final. */
export type OpenF1Client = {
  /** The tracked sessions of a season (testing left out); empty while none is published. */
  readonly fetchSessions: (
    request: SessionsRequest,
  ) => Promise<IntegrationResult<readonly OpenF1Session[]>>;
  /** The classification of a session; empty until OpenF1 has it (30 min after the session). */
  readonly fetchSessionResult: (
    request: SessionResultRequest,
  ) => Promise<IntegrationResult<readonly OpenF1ResultRow[]>>;
  /** The laps of one driver; empty when the driver did none. */
  readonly fetchLaps: (
    request: DriverDataRequest,
  ) => Promise<IntegrationResult<readonly OpenF1Lap[]>>;
  /** The tyre stints of all drivers. */
  readonly fetchStints: (
    request: SessionDataRequest,
  ) => Promise<IntegrationResult<readonly OpenF1Stint[]>>;
  /** The drivers of a session with their numbers and teams. */
  readonly fetchDrivers: (
    request: SessionDataRequest,
  ) => Promise<IntegrationResult<readonly OpenF1Driver[]>>;
  /** The positions of one car in a time window, ≈ 3.7 per second. */
  readonly fetchLocations: (
    request: LocationRequest,
  ) => Promise<IntegrationResult<readonly OpenF1Location[]>>;
};

export type OpenF1ClientOptions = {
  readonly fetchJson: FetchJson;
  readonly limiter: Limiter;
  readonly cache: OpenF1Cache;
  /** Tests point this at a local server. */
  readonly baseUrl?: URL;
};

const assertPositiveInteger = (name: string, value: number, min: number) => {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`Invalid OpenF1 ${name}: ${String(value)}`);
  }
};

const assertLocationWindow = (from: Date, to: Date) => {
  const windowMs = to.getTime() - from.getTime();
  // Written so that an invalid date (NaN) fails as well.
  if (!(windowMs > 0 && windowMs <= maxLocationWindowMs)) {
    throw new RangeError(`Invalid OpenF1 location window: ${String(windowMs)} ms`);
  }
};

type RowsRequest<Row extends z.ZodType> = {
  readonly endpoint: string;
  readonly params: Readonly<Record<string, string | number>>;
  readonly schema: z.ZodArray<Row>;
  readonly signal: AbortSignal | undefined;
};

export const createOpenF1Client = ({
  fetchJson,
  limiter,
  cache,
  baseUrl = openF1BaseUrl,
}: OpenF1ClientOptions): OpenF1Client => {
  const toUrl = ({ endpoint, params }: Pick<RowsRequest<z.ZodType>, 'endpoint' | 'params'>) => {
    const url = new URL(endpoint, baseUrl);
    for (const [name, value] of Object.entries(params)) {
      url.searchParams.set(name, String(value));
    }
    return url;
  };

  const fetchRows = <Row extends z.ZodType>(request: RowsRequest<Row>) =>
    fetchJson({
      source: 'openf1',
      url: toUrl(request),
      schema: request.schema,
      notFoundSchema: noResultsSchema,
      limiter,
      ...(request.signal !== undefined && { signal: request.signal }),
    });

  /** Like `fetchRows`, but data of a past session is requested only once. */
  const fetchSessionRows = async <Row extends z.ZodType>({
    session,
    ...request
  }: RowsRequest<Row> & Pick<SessionDataRequest, 'session'>): Promise<
    IntegrationResult<z.output<Row>[]>
  > => {
    assertPositiveInteger('session key', session.sessionKey, 1);
    const params = { session_key: session.sessionKey, ...request.params };
    const cacheKey = `${request.endpoint}${toUrl({ endpoint: request.endpoint, params }).search}`;
    // An entry the schema no longer accepts (a field was added to it) is fetched again.
    const cached = request.schema.safeParse(await cache.read(cacheKey));
    if (cached.success) {
      return { ok: true, data: cached.data };
    }
    const result = await fetchRows({ ...request, params });
    if (result.ok) {
      await cache.write({ cacheKey, payload: result.data, sessionEndsAt: session.endsAt });
    }
    return result;
  };

  return {
    fetchSessions: async ({ year, signal }) => {
      assertPositiveInteger('year', year, firstFreeSeason);
      const result = await fetchRows({
        endpoint: 'sessions',
        params: { year },
        schema: sessionsSchema,
        signal,
      });
      return result.ok ? { ok: true, data: mapSessions(result.data) } : result;
    },
    fetchSessionResult: async ({ sessionKey, signal }) => {
      assertPositiveInteger('session key', sessionKey, 1);
      const result = await fetchRows({
        endpoint: 'session_result',
        params: { session_key: sessionKey },
        schema: sessionResultSchema,
        signal,
      });
      return result.ok ? { ok: true, data: mapSessionResult(result.data) } : result;
    },
    fetchLaps: async ({ session, driverNumber, signal }) => {
      assertPositiveInteger('driver number', driverNumber, 1);
      const result = await fetchSessionRows({
        session,
        endpoint: 'laps',
        params: { driver_number: driverNumber },
        schema: lapsSchema,
        signal,
      });
      return result.ok ? { ok: true, data: mapLaps(result.data) } : result;
    },
    fetchStints: async ({ session, signal }) => {
      const result = await fetchSessionRows({
        session,
        endpoint: 'stints',
        params: {},
        schema: stintsSchema,
        signal,
      });
      return result.ok ? { ok: true, data: mapStints(result.data) } : result;
    },
    fetchDrivers: async ({ session, signal }) => {
      const result = await fetchSessionRows({
        session,
        endpoint: 'drivers',
        params: {},
        schema: driversSchema,
        signal,
      });
      return result.ok ? { ok: true, data: mapDrivers(result.data) } : result;
    },
    fetchLocations: async ({ session, driverNumber, from, to, signal }) => {
      assertPositiveInteger('driver number', driverNumber, 1);
      assertLocationWindow(from, to);
      const result = await fetchSessionRows({
        session,
        endpoint: 'location',
        // The operators `>=` and `<=` are split around the `=` of the query string.
        params: {
          driver_number: driverNumber,
          'date>': from.toISOString(),
          'date<': to.toISOString(),
        },
        schema: locationsSchema,
        signal,
      });
      return result.ok ? { ok: true, data: mapLocations(result.data) } : result;
    },
  };
};
