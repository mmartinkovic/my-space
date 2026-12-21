import type { OpenMeteoForecast } from './schemas.ts';

export type WeatherDay = {
  /** Calendar date in the requested time zone, `YYYY-MM-DD`. */
  readonly localDate: string;
  readonly weatherCode: number;
  readonly minTemperature: number;
  readonly maxTemperature: number;
  /** Highest precipitation probability of the day in percent; `null` = not in the forecast. */
  readonly precipitationProbability: number | null;
  readonly sunriseAt: Date;
  readonly sunsetAt: Date;
};

/** Temperatures in °C, wind in km/h, weather codes per WMO (DATA-SOURCES.md §1). */
export type WeatherForecast = {
  readonly current: {
    readonly observedAt: Date;
    readonly temperature: number;
    readonly weatherCode: number;
    readonly windSpeed: number;
  };
  /** Today at the time of the request and the two days after it. */
  readonly days: readonly [WeatherDay, WeatherDay, WeatherDay];
};

const fromUnixTime = (seconds: number): Date => new Date(seconds * 1_000);

export const mapForecast = ({
  current,
  daily,
  utc_offset_seconds: utcOffsetSeconds,
}: OpenMeteoForecast): WeatherForecast => {
  const mapDay = (index: 0 | 1 | 2): WeatherDay => ({
    // Open-Meteo starts every day at midnight of the request's offset, also after a DST change, so
    // the zone's own offset would give the previous date for the days after the clocks go back.
    localDate: fromUnixTime(daily.time[index] + utcOffsetSeconds)
      .toISOString()
      .slice(0, 10),
    weatherCode: daily.weather_code[index],
    minTemperature: daily.temperature_2m_min[index],
    maxTemperature: daily.temperature_2m_max[index],
    precipitationProbability: daily.precipitation_probability_max[index],
    sunriseAt: fromUnixTime(daily.sunrise[index]),
    sunsetAt: fromUnixTime(daily.sunset[index]),
  });
  return {
    current: {
      observedAt: fromUnixTime(current.time),
      temperature: current.temperature_2m,
      weatherCode: current.weather_code,
      windSpeed: current.wind_speed_10m,
    },
    days: [mapDay(0), mapDay(1), mapDay(2)],
  };
};
