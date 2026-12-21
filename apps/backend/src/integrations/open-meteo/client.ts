import type { FetchJson, IntegrationResult } from '../http/fetch-json.ts';
import { createLimiter, type Limiter } from '../http/limiter.ts';
import { forecastResponseSchema, type OpenMeteoForecast } from './schemas.ts';

export const openMeteoBaseUrl = new URL('https://api.open-meteo.com/v1/');

const currentVariables = ['temperature_2m', 'weather_code', 'wind_speed_10m'] as const;
const dailyVariables = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_probability_max',
  'sunrise',
  'sunset',
] as const;

/**
 * Below Open-Meteo's 600 calls/min, 5 000/h, 10 000/day and 300 000/month (DATA-SOURCES.md §1),
 * where a request counts once per location: at most 70 requests in any hour and 1 450 in any day,
 * so 8 700 calls with the 6 locations of the app. Create one and share it.
 */
export const createOpenMeteoLimiter = (): Limiter =>
  createLimiter([{ burst: 10, intervalMs: 60_000 }]);

export type Coordinates = {
  readonly latitude: number;
  readonly longitude: number;
};

export type ForecastsRequest = {
  /** At least one. */
  readonly locations: readonly Coordinates[];
  /** IANA name of the zone whose calendar days the forecast is split into. */
  readonly zone: string;
  readonly signal?: AbortSignal;
};

export type Forecasts = {
  /** In the order of the requested locations. */
  readonly forecasts: readonly OpenMeteoForecast[];
  /** How many calls the request counted as; `null` when the provider did not say. */
  readonly callCost: number | null;
};

export type OpenMeteoClient = {
  /** Current weather and the forecast for three days, for all locations in one request. */
  readonly fetchForecasts: (request: ForecastsRequest) => Promise<IntegrationResult<Forecasts>>;
};

export type OpenMeteoClientOptions = {
  readonly fetchJson: FetchJson;
  readonly limiter: Limiter;
  /** Overridden in tests with a local fake server. */
  readonly baseUrl?: URL;
};

const readCallCost = (headers: Headers): number | null => {
  const header = headers.get('x-ratelimit-cost');
  const cost = header === null ? Number.NaN : Number(header);
  return Number.isFinite(cost) ? cost : null;
};

export const createOpenMeteoClient = ({
  fetchJson,
  limiter,
  baseUrl = openMeteoBaseUrl,
}: OpenMeteoClientOptions): OpenMeteoClient => ({
  fetchForecasts: async ({ locations, zone, signal }) => {
    if (locations.length === 0) {
      throw new RangeError('A forecast needs at least one location');
    }
    const url = new URL('forecast', baseUrl);
    url.search = new URLSearchParams({
      latitude: locations.map(({ latitude }) => String(latitude)).join(','),
      longitude: locations.map(({ longitude }) => String(longitude)).join(','),
      current: currentVariables.join(','),
      daily: dailyVariables.join(','),
      timezone: zone,
      // ISO times would carry the offset of today for days after a DST change as well.
      timeformat: 'unixtime',
      forecast_days: '3',
    }).toString();
    let callCost: number | null = null;
    const result = await fetchJson({
      source: 'open_meteo',
      url,
      schema: forecastResponseSchema(locations.length),
      limiter,
      onResponseHeaders: (headers) => {
        callCost = readCallCost(headers);
      },
      isBodyPrivate: true,
      ...(signal !== undefined && { signal }),
    });
    return result.ok ? { ok: true, data: { forecasts: result.data, callCost } } : result;
  },
});
