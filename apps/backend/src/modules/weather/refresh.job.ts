import { asc } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { weatherLocation } from '../../db/schema/index.ts';
import { describeIntegrationError } from '../../integrations/http/fetch-json.ts';
import type { OpenMeteoClient } from '../../integrations/open-meteo/client.ts';
import type { JobLogger } from '../../jobs/boss.ts';
import type { JobDefinition } from '../../jobs/registry.ts';
import { readTimezone } from '../settings/timezone.ts';
import { createForecastRepository, type LocationForecast } from './forecast.repository.ts';

export type WeatherRefreshJobOptions = {
  readonly db: Database;
  readonly openMeteo: OpenMeteoClient;
  readonly clock: () => Date;
  readonly log: JobLogger;
};

/**
 * Stores the current forecast of every configured location, fetched with one request. When the
 * source fails, the last forecasts stay as they are.
 */
export const createWeatherRefreshJob = ({
  db,
  openMeteo,
  clock,
  log,
}: WeatherRefreshJobOptions): JobDefinition => {
  const repository = createForecastRepository({ db, log });

  return {
    name: 'weather.refresh',
    cronUtc: '*/30 * * * *',
    handler: async ({ signal }) => {
      const locations = await db
        .select({
          id: weatherLocation.id,
          latitude: weatherLocation.latitude,
          longitude: weatherLocation.longitude,
        })
        .from(weatherLocation)
        .orderBy(asc(weatherLocation.sortOrder));
      if (locations.length === 0) {
        await repository.replaceAll({ forecasts: [], fetchedAt: clock() });
        log.info({ locations: 0 }, 'no weather locations, nothing refreshed');
        return;
      }
      const zone = await readTimezone(db);
      const result = await openMeteo.fetchForecasts({ locations, zone, signal });
      if (!result.ok) {
        throw new Error(`Weather not refreshed: ${describeIntegrationError(result.error)}`);
      }
      const { forecasts, callCost } = result.data;
      const updates = locations.map(({ id }, index): LocationForecast => {
        const forecast = forecasts[index];
        if (forecast === undefined) {
          throw new Error(`Open-Meteo returned no forecast for location ${id}`);
        }
        return { locationId: id, forecast };
      });
      await repository.replaceAll({ forecasts: updates, fetchedAt: clock() });
      log.info({ locations: locations.length, callCost }, 'weather refreshed');
    },
  };
};
