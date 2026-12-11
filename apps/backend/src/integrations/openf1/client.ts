import type { FetchJson, IntegrationResult } from '../http/fetch-json.ts';
import { createLimiter, type Limiter } from '../http/limiter.ts';
import {
  mapSessionResult,
  mapSessions,
  type OpenF1ResultRow,
  type OpenF1Session,
} from './mapper.ts';
import { noResultsSchema, sessionResultSchema, sessionsSchema } from './schemas.ts';

export const openF1BaseUrl = new URL('https://api.openf1.org/v1/');

/** The first season OpenF1 serves without a key (DATA-SOURCES.md §4). */
const firstFreeSeason = 2023;

/**
 * Below OpenF1's free 3 req/s and 30 req/min (DATA-SOURCES.md §4): at most 2 requests in any
 * second and 3 + 24 = 27 in any minute. Create one and share it between all OpenF1 calls.
 */
export const createOpenF1Limiter = (): Limiter =>
  createLimiter([
    { burst: 1, intervalMs: 1_000 },
    { burst: 3, intervalMs: 2_500 },
  ]);

export type SessionsRequest = {
  readonly year: number;
  readonly signal?: AbortSignal;
};

export type SessionResultRequest = {
  readonly sessionKey: number;
  readonly signal?: AbortSignal;
};

export type OpenF1Client = {
  /** The tracked sessions of a season (testing left out); empty while none is published. */
  readonly fetchSessions: (
    request: SessionsRequest,
  ) => Promise<IntegrationResult<readonly OpenF1Session[]>>;
  /** The classification of a session; empty until OpenF1 has it (30 min after the session). */
  readonly fetchSessionResult: (
    request: SessionResultRequest,
  ) => Promise<IntegrationResult<readonly OpenF1ResultRow[]>>;
};

export type OpenF1ClientOptions = {
  readonly fetchJson: FetchJson;
  readonly limiter: Limiter;
  /** Tests point this at a local server. */
  readonly baseUrl?: URL;
};

const assertPositiveInteger = (name: string, value: number, min: number) => {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`Invalid OpenF1 ${name}: ${String(value)}`);
  }
};

export const createOpenF1Client = ({
  fetchJson,
  limiter,
  baseUrl = openF1BaseUrl,
}: OpenF1ClientOptions): OpenF1Client => ({
  fetchSessions: async ({ year, signal }) => {
    assertPositiveInteger('year', year, firstFreeSeason);
    const url = new URL('sessions', baseUrl);
    url.searchParams.set('year', String(year));
    const result = await fetchJson({
      source: 'openf1',
      url,
      schema: sessionsSchema,
      notFoundSchema: noResultsSchema,
      limiter,
      ...(signal !== undefined && { signal }),
    });
    return result.ok ? { ok: true, data: mapSessions(result.data) } : result;
  },
  fetchSessionResult: async ({ sessionKey, signal }) => {
    assertPositiveInteger('session key', sessionKey, 1);
    const url = new URL('session_result', baseUrl);
    url.searchParams.set('session_key', String(sessionKey));
    const result = await fetchJson({
      source: 'openf1',
      url,
      schema: sessionResultSchema,
      notFoundSchema: noResultsSchema,
      limiter,
      ...(signal !== undefined && { signal }),
    });
    return result.ok ? { ok: true, data: mapSessionResult(result.data) } : result;
  },
});
