import { z } from 'zod';
import type { FetchJson, IntegrationResult } from '../http/fetch-json.ts';
import { createLimiter, type Limiter } from '../http/limiter.ts';
import { mapMatches, mapTeams, type FootballFixture, type FootballTeam } from './mapper.ts';
import {
  footballCompetitions,
  matchesSchema,
  teamsSchema,
  type FootballCompetition,
} from './schemas.ts';

export const footballDataBaseUrl = new URL('https://api.football-data.org/v4/');

const dayMs = 86_400_000;
/** `GET /matches` answers `400` to a longer period. */
const maxDaysAcrossCompetitions = 10;

/**
 * Below the free tier's 10 requests per minute: at most 3 + 5 = 8 in any minute. The burst covers
 * one daily sync (PL, PD and CL). Create one and share it between all football-data.org calls.
 */
export const createFootballDataLimiter = (): Limiter =>
  createLimiter([{ burst: 3, intervalMs: 12_000 }]);

const headerNumber = (headers: Headers, name: string): number | undefined => {
  const value = headers.get(name);
  return value !== null && /^\d+$/.test(value) ? Number(value) : undefined;
};

/**
 * The limiter only knows the requests of this process, but the quota belongs to the token, which
 * e.g. a development PC may share. The reported remainder can be one too high (DATA-SOURCES.md §2),
 * so the last request counts as used up.
 */
const readQuotaPauseSeconds = (headers: Headers): number | undefined => {
  const remaining = headerNumber(headers, 'x-requests-available-minute');
  return remaining !== undefined && remaining <= 1
    ? headerNumber(headers, 'x-requestcounter-reset')
    : undefined;
};

/** UTC calendar days, `YYYY-MM-DD`; both ends are included. */
export type DayRange = {
  readonly from: string;
  readonly to: string;
};

export type CompetitionMatchesRequest = DayRange & {
  readonly competition: FootballCompetition;
  readonly signal?: AbortSignal;
};

export type AllMatchesRequest = DayRange & {
  readonly signal?: AbortSignal;
};

export type CompetitionTeamsRequest = {
  readonly competition: FootballCompetition;
  readonly signal?: AbortSignal;
};

export type FootballDataClient = {
  /** Matches of one competition; for the daily sync with its long window. */
  readonly fetchCompetitionMatches: (
    request: CompetitionMatchesRequest,
  ) => Promise<IntegrationResult<readonly FootballFixture[]>>;
  /** Matches of all followed competitions in one request, for at most 10 days; for polling. */
  readonly fetchAllMatches: (
    request: AllMatchesRequest,
  ) => Promise<IntegrationResult<readonly FootballFixture[]>>;
  /** Teams of the current season. */
  readonly fetchCompetitionTeams: (
    request: CompetitionTeamsRequest,
  ) => Promise<IntegrationResult<readonly FootballTeam[]>>;
};

export type FootballDataClientOptions = {
  readonly fetchJson: FetchJson;
  readonly limiter: Limiter;
  /** Secret; sent only in the `X-Auth-Token` header. */
  readonly token: string;
  /** Tests point this at a local server. */
  readonly baseUrl?: URL;
};

const dayStart = (day: string): number => {
  if (!z.iso.date().safeParse(day).success) {
    throw new RangeError(`Invalid day: ${day}`);
  }
  return Date.parse(`${day}T00:00:00Z`);
};

/** Number of days in the range, counting both ends. */
const countDays = ({ from, to }: DayRange): number => {
  const days = (dayStart(to) - dayStart(from)) / dayMs + 1;
  if (days < 1) {
    throw new RangeError(`Invalid day range: ${from} to ${to}`);
  }
  return days;
};

const dayAfter = (day: string): string =>
  new Date(dayStart(day) + dayMs).toISOString().slice(0, 10);

export const createFootballDataClient = ({
  fetchJson,
  limiter,
  token,
  baseUrl = footballDataBaseUrl,
}: FootballDataClientOptions): FootballDataClient => {
  const get = <Schema extends z.ZodType>({
    url,
    schema,
    signal,
  }: {
    readonly url: URL;
    readonly schema: Schema;
    readonly signal: AbortSignal | undefined;
  }) =>
    fetchJson({
      source: 'football_data',
      url,
      schema,
      limiter,
      headers: { 'X-Auth-Token': token },
      readQuotaPauseSeconds,
      ...(signal !== undefined && { signal }),
    });

  return {
    fetchCompetitionMatches: async ({ competition, from, to, signal }) => {
      countDays({ from, to });
      const url = new URL(`competitions/${competition}/matches`, baseUrl);
      url.searchParams.set('dateFrom', from);
      // Included in the result here, but not by `GET /matches` below.
      url.searchParams.set('dateTo', to);
      const result = await get({ url, schema: matchesSchema, signal });
      return result.ok ? { ok: true, data: mapMatches(result.data) } : result;
    },
    fetchAllMatches: async ({ from, to, signal }) => {
      if (countDays({ from, to }) > maxDaysAcrossCompetitions) {
        throw new RangeError(
          `More than ${String(maxDaysAcrossCompetitions)} days: ${from} to ${to}`,
        );
      }
      const url = new URL('matches', baseUrl);
      url.searchParams.set('competitions', footballCompetitions.join(','));
      url.searchParams.set('dateFrom', from);
      url.searchParams.set('dateTo', dayAfter(to));
      const result = await get({ url, schema: matchesSchema, signal });
      return result.ok ? { ok: true, data: mapMatches(result.data) } : result;
    },
    fetchCompetitionTeams: async ({ competition, signal }) => {
      const url = new URL(`competitions/${competition}/teams`, baseUrl);
      const result = await get({ url, schema: teamsSchema, signal });
      return result.ok ? { ok: true, data: mapTeams(result.data) } : result;
    },
  };
};
