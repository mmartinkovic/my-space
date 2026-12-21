import { describe, expect, it } from 'vitest';
import {
  circuitWinnersSchema,
  qualifyingResultSchema,
  raceResultSchema,
  seasonConstructorsSchema,
  seasonDriversSchema,
  seasonScheduleSchema,
  sprintResultSchema,
} from './schemas.ts';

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

const driver = {
  driverId: 'a',
  permanentNumber: '7',
  code: 'AAA',
  givenName: 'A',
  familyName: 'B',
  nationality: 'British',
};
const constructor = { constructorId: 'c', name: 'C', nationality: 'French' };

const raceRow = {
  position: '1',
  positionText: '1',
  points: '12.5',
  grid: '3',
  laps: '58',
  status: 'Finished',
  Time: { time: '1:23:06.801' },
  Driver: driver,
  Constructor: constructor,
};
const qualifyingRow = {
  position: '1',
  Q1: '1:19.507',
  Driver: driver,
  Constructor: constructor,
};

const roundResponse = (races: readonly object[], total: string) => ({
  MRData: { total, RaceTable: { Races: races } },
});

describe('session result schemas', () => {
  it.each([
    { result: 'race', schema: raceResultSchema, key: 'Results', row: raceRow },
    { result: 'sprint', schema: sprintResultSchema, key: 'SprintResults', row: raceRow },
    {
      result: 'qualifying',
      schema: qualifyingResultSchema,
      key: 'QualifyingResults',
      row: qualifyingRow,
    },
  ])('reads the rows of a $result and refuses a cut-off page', ({ schema, key, row }) => {
    const races = [{ [key]: [row, { ...row, position: '2' }] }];

    expect(schema.parse(roundResponse(races, '2')).map(({ position }) => position)).toEqual([1, 2]);
    expect(schema.parse(roundResponse([], '0'))).toEqual([]);
    expect(schema.safeParse(roundResponse(races, '3')).success).toBe(false);
    expect(schema.safeParse(roundResponse([], '1')).success).toBe(false);
  });

  it('accepts half points', () => {
    const response = roundResponse([{ Results: [raceRow] }], '1');

    expect(raceResultSchema.parse(response)[0]?.points).toBe(12.5);
  });

  it.each([
    { problem: 'the rows of another session', races: [{ SprintResults: [raceRow] }] },
    { problem: 'more than one race', races: [{ Results: [raceRow] }, { Results: [] }] },
    { problem: 'position 0', races: [{ Results: [{ ...raceRow, position: '0' }] }] },
    { problem: 'negative points', races: [{ Results: [{ ...raceRow, points: '-1' }] }] },
    { problem: 'a non-numeric lap count', races: [{ Results: [{ ...raceRow, laps: 'all' }] }] },
    { problem: 'a row without a status', races: [{ Results: [{ ...raceRow, status: '' }] }] },
    {
      problem: 'a driver code that is not three letters long',
      races: [{ Results: [{ ...raceRow, Driver: { ...driver, code: 'AA' } }] }],
    },
  ])('rejects $problem', ({ races }) => {
    expect(raceResultSchema.safeParse(roundResponse(races, '1')).success).toBe(false);
  });
});

describe('season list schemas', () => {
  it('refuses a cut-off driver list', () => {
    const drivers = (total: string) => ({ MRData: { total, DriverTable: { Drivers: [driver] } } });

    expect(seasonDriversSchema.safeParse(drivers('1')).success).toBe(true);
    expect(seasonDriversSchema.safeParse(drivers('2')).success).toBe(false);
  });

  it('refuses a cut-off constructor list', () => {
    const constructors = (total: string) => ({
      MRData: { total, ConstructorTable: { Constructors: [constructor] } },
    });

    expect(seasonConstructorsSchema.safeParse(constructors('1')).success).toBe(true);
    expect(seasonConstructorsSchema.safeParse(constructors('2')).success).toBe(false);
  });
});
