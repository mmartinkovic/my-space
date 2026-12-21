import type { z } from 'zod';
import type { FetchJson, IntegrationResult } from '../http/fetch-json.ts';
import { createLimiter, type Limiter } from '../http/limiter.ts';
import {
  type F1Constructor,
  type F1Driver,
  type F1ResultRow,
  mapCircuitWinners,
  mapQualifyingResult,
  mapRaceResult,
  mapSeasonConstructors,
  mapSeasonDrivers,
  mapSeasonSchedule,
  type ScheduledWeekend,
  type WonRace,
} from './mapper.ts';
import {
  circuitWinnersSchema,
  qualifyingResultSchema,
  raceResultSchema,
  seasonConstructorsSchema,
  seasonDriversSchema,
  seasonScheduleSchema,
  sprintResultSchema,
} from './schemas.ts';

export const jolpicaBaseUrl = new URL('https://api.jolpi.ca/ergast/f1/');

/** The largest page Jolpica serves; every list below fits (the longest: 76 winners at Monza). */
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

export type SeasonRequest = {
  readonly season: number;
  readonly signal?: AbortSignal;
};

export type RoundRequest = SeasonRequest & {
  readonly round: number;
};

export type CircuitWinnersRequest = {
  readonly jolpicaCircuitId: string;
  readonly signal?: AbortSignal;
};

/** Jolpica ids are slugs such as `red_bull_ring` or `ain-diab`; nothing else may enter the path. */
const circuitIdPattern = /^[a-z0-9_-]+$/;

export type JolpicaClient = {
  /** Race weekends of a season with their sessions; empty while the calendar is unpublished. */
  readonly fetchSeasonSchedule: (
    request: SeasonRequest,
  ) => Promise<IntegrationResult<readonly ScheduledWeekend[]>>;
  /** Every race held at a circuit with its winner, newest first; empty before its first race. */
  readonly fetchCircuitWinners: (
    request: CircuitWinnersRequest,
  ) => Promise<IntegrationResult<readonly WonRace[]>>;
  /** Classification of a Grand Prix; empty while there is no result. */
  readonly fetchRaceResult: (
    request: RoundRequest,
  ) => Promise<IntegrationResult<readonly F1ResultRow[]>>;
  /** Classification of a sprint; empty while there is no result or when the round has no sprint. */
  readonly fetchSprintResult: (
    request: RoundRequest,
  ) => Promise<IntegrationResult<readonly F1ResultRow[]>>;
  /** Classification of the qualifying for the Grand Prix; empty while there is no result. */
  readonly fetchQualifyingResult: (
    request: RoundRequest,
  ) => Promise<IntegrationResult<readonly F1ResultRow[]>>;
  /** Drivers of a season with the reserve drivers of practice sessions, incomplete entries left out. */
  readonly fetchSeasonDrivers: (
    request: SeasonRequest,
  ) => Promise<IntegrationResult<readonly F1Driver[]>>;
  /** Every constructor of a season. */
  readonly fetchSeasonConstructors: (
    request: SeasonRequest,
  ) => Promise<IntegrationResult<readonly F1Constructor[]>>;
};

export type JolpicaClientOptions = {
  readonly fetchJson: FetchJson;
  readonly limiter: Limiter;
  /** Tests point this at a local server. */
  readonly baseUrl?: URL;
};

type PageRequest<Schema extends z.ZodType> = {
  /** Relative to the base URL, with a trailing slash. */
  readonly path: string;
  readonly schema: Schema;
  readonly signal: AbortSignal | undefined;
};

const seasonPath = (season: number): string => {
  if (!Number.isInteger(season) || season < 1950 || season > 9999) {
    throw new RangeError(`Invalid F1 season: ${String(season)}`);
  }
  return `${String(season)}/`;
};

const roundPath = ({ season, round }: Pick<RoundRequest, 'season' | 'round'>): string => {
  if (!Number.isInteger(round) || round < 1 || round > 99) {
    throw new RangeError(`Invalid F1 round: ${String(round)}`);
  }
  return `${seasonPath(season)}${String(round)}/`;
};

export const createJolpicaClient = ({
  fetchJson,
  limiter,
  baseUrl = jolpicaBaseUrl,
}: JolpicaClientOptions): JolpicaClient => {
  const fetchPage = <Schema extends z.ZodType>({ path, schema, signal }: PageRequest<Schema>) => {
    const url = new URL(path, baseUrl);
    url.searchParams.set('limit', String(maxPageSize));
    return fetchJson({
      source: 'jolpica',
      url,
      schema,
      limiter,
      ...(signal !== undefined && { signal }),
    });
  };

  return {
    fetchSeasonSchedule: async ({ season, signal }) => {
      const path = `${seasonPath(season)}races/`;
      const result = await fetchPage({ path, schema: seasonScheduleSchema, signal });
      return result.ok ? { ok: true, data: mapSeasonSchedule(result.data) } : result;
    },
    fetchCircuitWinners: async ({ jolpicaCircuitId, signal }) => {
      if (!circuitIdPattern.test(jolpicaCircuitId)) {
        throw new RangeError(`Invalid Jolpica circuit id: ${jolpicaCircuitId}`);
      }
      const path = `circuits/${jolpicaCircuitId}/results/1/`;
      const result = await fetchPage({ path, schema: circuitWinnersSchema, signal });
      return result.ok ? { ok: true, data: mapCircuitWinners(result.data) } : result;
    },
    fetchRaceResult: async ({ season, round, signal }) => {
      const path = `${roundPath({ season, round })}results/`;
      const result = await fetchPage({ path, schema: raceResultSchema, signal });
      return result.ok ? { ok: true, data: mapRaceResult(result.data) } : result;
    },
    fetchSprintResult: async ({ season, round, signal }) => {
      const path = `${roundPath({ season, round })}sprint/`;
      const result = await fetchPage({ path, schema: sprintResultSchema, signal });
      return result.ok ? { ok: true, data: mapRaceResult(result.data) } : result;
    },
    fetchQualifyingResult: async ({ season, round, signal }) => {
      const path = `${roundPath({ season, round })}qualifying/`;
      const result = await fetchPage({ path, schema: qualifyingResultSchema, signal });
      return result.ok ? { ok: true, data: mapQualifyingResult(result.data) } : result;
    },
    fetchSeasonDrivers: async ({ season, signal }) => {
      const path = `${seasonPath(season)}drivers/`;
      const result = await fetchPage({ path, schema: seasonDriversSchema, signal });
      return result.ok ? { ok: true, data: mapSeasonDrivers(result.data) } : result;
    },
    fetchSeasonConstructors: async ({ season, signal }) => {
      const path = `${seasonPath(season)}constructors/`;
      const result = await fetchPage({ path, schema: seasonConstructorsSchema, signal });
      return result.ok ? { ok: true, data: mapSeasonConstructors(result.data) } : result;
    },
  };
};
