import { z } from 'zod';

const temperature = z.number();
/** WMO weather interpretation code, 0–99. */
const weatherCode = z.number().int().min(0).max(99);
/** Seconds since 1970 in UTC (`timeformat=unixtime`). */
const unixTime = z.number().int().nonnegative();

/** `daily` has one array per variable, each with a value for every requested day. */
const threeDays = <Item extends z.ZodType>(item: Item) => z.tuple([item, item, item]);

/**
 * The forecast of one location, without the coordinates of the response: they are personal data
 * that nothing needs again.
 */
export const forecastSchema = z.object({
  /** Offset at the time of the request; it also sets the start of every day in `daily.time`. */
  utc_offset_seconds: z.number().int(),
  current: z.object({
    time: unixTime,
    temperature_2m: temperature,
    weather_code: weatherCode,
    /** km/h. */
    wind_speed_10m: z.number().nonnegative(),
  }),
  daily: z.object({
    time: threeDays(unixTime),
    weather_code: threeDays(weatherCode),
    temperature_2m_max: threeDays(temperature),
    temperature_2m_min: threeDays(temperature),
    /** Percent. */
    precipitation_probability_max: threeDays(z.number().min(0).max(100).nullable()),
    sunrise: threeDays(unixTime),
    sunset: threeDays(unixTime),
  }),
});

export type OpenMeteoForecast = z.output<typeof forecastSchema>;

/**
 * `GET /v1/forecast` for `locationCount` locations (DATA-SOURCES.md §1): an array in the order of
 * the request, or the bare object when there is only one.
 */
export const forecastResponseSchema = (
  locationCount: number,
): z.ZodType<readonly OpenMeteoForecast[]> =>
  locationCount === 1
    ? forecastSchema.transform((forecast) => [forecast])
    : z.array(forecastSchema).length(locationCount);
