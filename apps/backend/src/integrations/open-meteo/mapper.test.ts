import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { mapForecast } from './mapper.ts';
import { forecastResponseSchema, type OpenMeteoForecast } from './schemas.ts';

const readFixture = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));

const [berlin, ...others] = forecastResponseSchema(3).parse(
  await readFixture('forecast-multi.json'),
);
if (berlin === undefined) throw new Error('The fixture has no forecast');

describe('mapForecast', () => {
  it('maps the current weather and three days of a location', () => {
    expect(mapForecast(berlin)).toEqual({
      current: {
        observedAt: new Date('2026-12-21T08:45:00Z'),
        temperature: 4.4,
        weatherCode: 2,
        windSpeed: 7,
      },
      days: [
        {
          localDate: '2026-12-21',
          weatherCode: 3,
          minTemperature: 2.8,
          maxTemperature: 6.3,
          precipitationProbability: 0,
          sunriseAt: new Date('2026-12-21T07:14:45Z'),
          sunsetAt: new Date('2026-12-21T14:54:03Z'),
        },
        {
          localDate: '2026-12-22',
          weatherCode: 3,
          minTemperature: 1.3,
          maxTemperature: 5.2,
          precipitationProbability: 3,
          sunriseAt: new Date('2026-12-22T07:15:16Z'),
          sunsetAt: new Date('2026-12-22T14:54:34Z'),
        },
        {
          localDate: '2026-12-23',
          weatherCode: 61,
          minTemperature: 1.5,
          maxTemperature: 4.9,
          precipitationProbability: 49,
          sunriseAt: new Date('2026-12-23T07:15:44Z'),
          sunsetAt: new Date('2026-12-23T14:55:07Z'),
        },
      ],
    });
  });

  it('keeps the locations of one response apart, in the order of the request', () => {
    expect([berlin, ...others].map((forecast) => mapForecast(forecast).current)).toMatchObject([
      { temperature: 4.4, weatherCode: 2 },
      { temperature: 7.9, weatherCode: 2 },
      { temperature: 0.5, weatherCode: 71 },
    ]);
  });

  it('keeps an unknown precipitation probability as null', () => {
    const forecast: OpenMeteoForecast = {
      ...berlin,
      daily: { ...berlin.daily, precipitation_probability_max: [null, 3, 49] },
    };

    expect(mapForecast(forecast).days[0].precipitationProbability).toBeNull();
  });

  // Open-Meteo keeps the offset of the request for all days, so a day after the change starts at
  // 23:00 of the previous date (autumn) or at 01:00 (spring) in local time.
  it.each([
    {
      change: 'the clocks go back',
      offsetSeconds: 7_200,
      starts: ['2026-10-23T22:00:00Z', '2026-10-24T22:00:00Z', '2026-10-25T22:00:00Z'],
      dates: ['2026-10-24', '2026-10-25', '2026-10-26'],
    },
    {
      change: 'the clocks go forward',
      offsetSeconds: 3_600,
      starts: ['2027-03-26T23:00:00Z', '2027-03-27T23:00:00Z', '2027-03-28T23:00:00Z'],
      dates: ['2027-03-27', '2027-03-28', '2027-03-29'],
    },
  ])('names every day by its own date when $change', ({ offsetSeconds, starts, dates }) => {
    const [first = '', second = '', third = ''] = starts;
    const seconds = (instant: string) => Date.parse(instant) / 1_000;
    const forecast: OpenMeteoForecast = {
      ...berlin,
      utc_offset_seconds: offsetSeconds,
      daily: { ...berlin.daily, time: [seconds(first), seconds(second), seconds(third)] },
    };

    expect(mapForecast(forecast).days.map(({ localDate }) => localDate)).toEqual(dates);
  });
});
