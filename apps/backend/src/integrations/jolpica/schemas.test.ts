import { describe, expect, it } from 'vitest';
import { circuitWinnersSchema, seasonScheduleSchema } from './schemas.ts';

const race = {
  season: '2026',
  round: '1',
  raceName: 'Test Grand Prix',
  Circuit: {
    circuitId: 'test',
    url: 'https://en.wikipedia.org/wiki/Test',
    circuitName: 'Test Circuit',
    Location: { lat: '-37.8497', long: '144.968', locality: 'A', country: 'B' },
  },
  date: '2026-03-08',
  time: '04:00:00Z',
  Qualifying: { date: '2026-03-07', time: '05:00:00Z' },
};

const schedule = (races: readonly object[], total = String(races.length)) => ({
  MRData: { total, RaceTable: { Races: races } },
});

describe('seasonScheduleSchema', () => {
  it('accepts a complete schedule', () => {
    expect(seasonScheduleSchema.safeParse(schedule([race])).success).toBe(true);
  });

  it.each([
    { problem: 'a page cut off by pagination', input: schedule([race], '31') },
    {
      problem: 'a latitude out of range',
      input: schedule([
        {
          ...race,
          Circuit: { ...race.Circuit, Location: { ...race.Circuit.Location, lat: '91' } },
        },
      ]),
    },
    {
      problem: 'a non-numeric longitude',
      input: schedule([
        {
          ...race,
          Circuit: { ...race.Circuit, Location: { ...race.Circuit.Location, long: 'east' } },
        },
      ]),
    },
    {
      problem: 'a circuit link that is not http(s)',
      input: schedule([{ ...race, Circuit: { ...race.Circuit, url: 'javascript:alert(1)' } }]),
    },
    { problem: 'a time without the UTC marker', input: schedule([{ ...race, time: '04:00:00' }]) },
    {
      problem: 'an impossible date',
      input: schedule([{ ...race, Qualifying: { date: '2026-02-30', time: '05:00:00Z' } }]),
    },
    { problem: 'a non-numeric round', input: schedule([{ ...race, round: 'one' }]) },
  ])('rejects $problem', ({ input }) => {
    expect(seasonScheduleSchema.safeParse(input).success).toBe(false);
  });
});

const winner = {
  position: '1',
  laps: '57',
  Driver: { driverId: 'a', givenName: 'A', familyName: 'B' },
  Constructor: { constructorId: 'c', name: 'C' },
};

const wonRace = {
  season: '2026',
  round: '1',
  raceName: 'Test Grand Prix',
  date: '2026-03-08',
  Results: [winner],
};

const winnersResponse = (races: readonly object[], total = String(races.length)) => ({
  MRData: { total, RaceTable: { Races: races } },
});

describe('circuitWinnersSchema', () => {
  it.each([
    { response: 'a single winner', input: winnersResponse([wonRace]) },
    {
      response: 'a shared win, which the total counts twice',
      input: winnersResponse([{ ...wonRace, Results: [winner, winner] }], '2'),
    },
  ])('accepts $response', ({ input }) => {
    expect(circuitWinnersSchema.safeParse(input).success).toBe(true);
  });

  it.each([
    { problem: 'a page cut off by pagination', input: winnersResponse([wonRace], '2') },
    {
      problem: 'a race without a winner',
      input: winnersResponse([{ ...wonRace, Results: [] }], '0'),
    },
    {
      problem: 'a driver who did not win',
      input: winnersResponse([{ ...wonRace, Results: [{ ...winner, position: '2' }] }]),
    },
    {
      problem: 'a non-numeric lap count',
      input: winnersResponse([{ ...wonRace, Results: [{ ...winner, laps: 'all' }] }]),
    },
    { problem: 'an impossible date', input: winnersResponse([{ ...wonRace, date: '2026-02-30' }]) },
  ])('rejects $problem', ({ input }) => {
    expect(circuitWinnersSchema.safeParse(input).success).toBe(false);
  });
});
