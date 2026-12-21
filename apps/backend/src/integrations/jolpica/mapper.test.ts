import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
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
  type JolpicaRaceResultRow,
  qualifyingResultSchema,
  raceResultSchema,
  seasonConstructorsSchema,
  seasonDriversSchema,
  seasonScheduleSchema,
  sprintResultSchema,
} from './schemas.ts';

const loadFixture = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));

const mapFixture = async (name: string): Promise<readonly ScheduledWeekend[]> =>
  mapSeasonSchedule(seasonScheduleSchema.parse(await loadFixture(name)));

const session = (type: string, startsAt: string, endsAt: string) => ({
  type,
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
});

const weekends = await mapFixture('races-2026.json');

describe('mapSeasonSchedule on the recorded 2026 schedule', () => {
  it('maps every round in order', () => {
    expect(weekends.map(({ round }) => round)).toEqual(
      Array.from({ length: 23 }, (_, index) => index + 1),
    );
    expect(weekends.every(({ season }) => season === 2026)).toBe(true);
  });

  it.each([
    {
      weekend: 'normal',
      round: 1,
      expected: {
        season: 2026,
        round: 1,
        name: 'Australian Grand Prix',
        circuit: {
          jolpicaCircuitId: 'albert_park',
          name: 'Albert Park Grand Prix Circuit',
          locality: 'Melbourne',
          country: 'Australia',
          latitude: -37.8497,
          longitude: 144.968,
          wikiUrl: 'https://en.wikipedia.org/wiki/Albert_Park_Circuit',
        },
        isSprint: false,
        sessions: [
          session('fp1', '2026-03-06T01:30:00Z', '2026-03-06T02:30:00Z'),
          session('fp2', '2026-03-06T05:00:00Z', '2026-03-06T06:00:00Z'),
          session('fp3', '2026-03-07T01:30:00Z', '2026-03-07T02:30:00Z'),
          session('qualifying', '2026-03-07T05:00:00Z', '2026-03-07T06:00:00Z'),
          session('race', '2026-03-08T04:00:00Z', '2026-03-08T06:00:00Z'),
        ],
      },
    },
    {
      weekend: 'sprint',
      round: 2,
      expected: {
        season: 2026,
        round: 2,
        name: 'Chinese Grand Prix',
        circuit: {
          jolpicaCircuitId: 'shanghai',
          name: 'Shanghai International Circuit',
          locality: 'Shanghai',
          country: 'China',
          latitude: 31.3389,
          longitude: 121.22,
          wikiUrl: 'https://en.wikipedia.org/wiki/Shanghai_International_Circuit',
        },
        isSprint: true,
        sessions: [
          session('fp1', '2026-03-13T03:30:00Z', '2026-03-13T04:30:00Z'),
          session('sprint_qualifying', '2026-03-13T07:30:00Z', '2026-03-13T08:15:00Z'),
          session('sprint', '2026-03-14T03:00:00Z', '2026-03-14T04:00:00Z'),
          session('qualifying', '2026-03-14T07:00:00Z', '2026-03-14T08:00:00Z'),
          session('race', '2026-03-15T07:00:00Z', '2026-03-15T09:00:00Z'),
        ],
      },
    },
  ])('maps a $weekend weekend (round $round)', ({ round, expected }) => {
    expect(weekends.find((weekend) => weekend.round === round)).toEqual(expected);
  });

  it('gives sprint weekends sprint sessions and the others three practices', () => {
    const sessionTypes = (weekend: ScheduledWeekend) =>
      weekend.sessions.map(({ type }) => type).join(',');
    const sprintRounds = weekends.filter(({ isSprint }) => isSprint).map(({ round }) => round);

    expect(sprintRounds).toEqual([2, 4, 5, 9, 12, 17]);
    for (const weekend of weekends) {
      expect(sessionTypes(weekend)).toBe(
        weekend.isSprint
          ? 'fp1,sprint_qualifying,sprint,qualifying,race'
          : 'fp1,fp2,fp3,qualifying,race',
      );
    }
  });
});

describe('mapSeasonSchedule edge cases', () => {
  it('maps a season whose calendar is not published yet to no weekends', async () => {
    expect(await mapFixture('races-2027-unpublished.json')).toEqual([]);
  });

  it('leaves out sessions without a published time and sorts rounds', () => {
    const fixture = {
      MRData: {
        total: '2',
        RaceTable: {
          Races: [
            {
              season: '2027',
              round: '2',
              raceName: 'Second Grand Prix',
              Circuit: {
                circuitId: 'second',
                url: 'https://en.wikipedia.org/wiki/Second',
                circuitName: 'Second Circuit',
                Location: { lat: '10', long: '-20.5', locality: 'B', country: 'C' },
              },
              date: '2027-03-21',
              FirstPractice: { date: '2027-03-19', time: '10:30:00Z' },
              Qualifying: { date: '2027-03-20' },
            },
            {
              season: '2027',
              round: '1',
              raceName: 'First Grand Prix',
              Circuit: {
                circuitId: 'first',
                url: 'https://en.wikipedia.org/wiki/First',
                circuitName: 'First Circuit',
                Location: { lat: '0', long: '0', locality: 'A', country: 'C' },
              },
              date: '2027-03-14',
              time: '23:00:00Z',
            },
          ],
        },
      },
    };

    const mapped = mapSeasonSchedule(seasonScheduleSchema.parse(fixture));

    expect(mapped.map(({ round, sessions }) => ({ round, sessions }))).toEqual([
      {
        round: 1,
        sessions: [session('race', '2027-03-14T23:00:00Z', '2027-03-15T01:00:00Z')],
      },
      {
        round: 2,
        sessions: [session('fp1', '2027-03-19T10:30:00Z', '2027-03-19T11:30:00Z')],
      },
    ]);
  });
});

const mapWinnersFixture = async (name: string): Promise<readonly WonRace[]> =>
  mapCircuitWinners(circuitWinnersSchema.parse(await loadFixture(name)));

describe('mapCircuitWinners', () => {
  it('maps the recorded Miami winners, newest race first', async () => {
    const races = await mapWinnersFixture('winners-miami.json');

    expect(races[0]).toEqual({
      season: 2026,
      round: 4,
      raceName: 'Miami Grand Prix',
      date: '2026-05-03',
      laps: 57,
      winners: [
        {
          jolpicaDriverId: 'antonelli',
          givenName: 'Andrea Kimi',
          familyName: 'Antonelli',
          jolpicaConstructorId: 'mercedes',
          constructorName: 'Mercedes',
        },
      ],
    });
    expect(
      races.map(({ season, winners }) => [season, ...winners.map(({ familyName }) => familyName)]),
    ).toEqual([
      [2026, 'Antonelli'],
      [2025, 'Piastri'],
      [2024, 'Norris'],
      [2023, 'Verstappen'],
      [2022, 'Verstappen'],
    ]);
  });

  it('keeps both drivers of a shared win as one race', async () => {
    const races = await mapWinnersFixture('winners-aintree.json');

    expect(races.map(({ season }) => season)).toEqual([1962, 1961, 1959, 1957, 1955]);
    expect(races.find(({ season }) => season === 1957)).toMatchObject({
      laps: 90,
      winners: [{ jolpicaDriverId: 'brooks' }, { jolpicaDriverId: 'moss' }],
    });
  });

  it('orders two races of one season by round', async () => {
    const response = circuitWinnersSchema.parse(await loadFixture('winners-miami.json'));
    const [race] = response.MRData.RaceTable.Races;
    if (race === undefined) {
      throw new Error('the fixture has no race');
    }
    const Races = [2, 10, 9].map((round) => ({ ...race, round }));

    expect(
      mapCircuitWinners({ MRData: { total: 3, RaceTable: { Races } } }).map(({ round }) => round),
    ).toEqual([10, 9, 2]);
  });

  it('maps a circuit without a finished race to no races', () => {
    const empty = circuitWinnersSchema.parse({ MRData: { total: '0', RaceTable: { Races: [] } } });

    expect(mapCircuitWinners(empty)).toEqual([]);
  });
});

const race = mapRaceResult(raceResultSchema.parse(await loadFixture('results-2026-1.json')));
const sprint = mapRaceResult(sprintResultSchema.parse(await loadFixture('sprint-2026-4.json')));
const qualifying = mapQualifyingResult(
  qualifyingResultSchema.parse(await loadFixture('qualifying-2026-1.json')),
);

describe('mapRaceResult', () => {
  it('maps every column of the winner of the recorded race', () => {
    expect(race).toHaveLength(22);
    expect(race[0]).toEqual({
      driver: {
        jolpicaDriverId: 'russell',
        code: 'RUS',
        permanentNumber: 63,
        givenName: 'George',
        familyName: 'Russell',
        nationality: 'British',
      },
      team: { jolpicaConstructorId: 'mercedes', name: 'Mercedes', nationality: 'German' },
      position: 1,
      grid: 1,
      points: 25,
      status: 'Finished',
      laps: 58,
      timeText: '1:23:06.801',
      q1: null,
      q2: null,
      q3: null,
    });
  });

  it.each([
    {
      driver: 'antonelli',
      kind: 'on the lead lap',
      expected: { position: 2, status: 'Finished', laps: 58, timeText: '+2.974' },
    },
    {
      driver: 'bearman',
      kind: 'one lap down',
      expected: { position: 7, status: 'Lapped', laps: 57, timeText: '+1 LAP' },
    },
    {
      driver: 'perez',
      kind: 'three laps down',
      expected: { position: 16, status: 'Lapped', laps: 55, timeText: '+3 LAPS' },
    },
    {
      driver: 'stroll',
      kind: 'lapped but not classified',
      expected: { position: null, status: 'Lapped', laps: 43, timeText: null },
    },
    {
      driver: 'alonso',
      kind: 'retired',
      expected: { position: null, status: 'Retired', laps: 21, timeText: null },
    },
    {
      driver: 'piastri',
      kind: 'not started',
      expected: { position: null, status: 'Did not start', laps: 0, timeText: null },
    },
  ])('maps a driver who is $kind', ({ driver, expected }) => {
    expect(race.find((row) => row.driver.jolpicaDriverId === driver)).toMatchObject(expected);
  });

  it('maps a sprint with a disqualified driver', () => {
    expect(sprint).toHaveLength(22);
    expect(sprint[0]).toMatchObject({ position: 1, points: 8, laps: 19, timeText: '29:15.045' });
    expect(sprint.find(({ status }) => status === 'Disqualified')).toMatchObject({
      driver: { jolpicaDriverId: 'bortoleto' },
      position: null,
      laps: 19,
      timeText: null,
    });
  });

  it('gives no time to a classified driver who retired near the end', async () => {
    const [winner, second] = raceResultSchema.parse(await loadFixture('results-2026-1.json'));
    if (winner === undefined || second === undefined) {
      throw new Error('the fixture has no rows');
    }
    // As recorded for round 12 of 2026: classified, status `Retired`, an empty time.
    const retired: JolpicaRaceResultRow = {
      ...second,
      laps: 55,
      status: 'Retired',
      Time: { time: null },
    };

    expect(mapRaceResult([winner, retired])[1]).toMatchObject({
      position: 2,
      status: 'Retired',
      timeText: null,
    });
  });

  it('gives no gap to a lapped driver when the winner is unknown', async () => {
    const rows = raceResultSchema.parse(await loadFixture('results-2026-1.json'));
    const lapped = rows.filter(({ positionText }) => positionText === '7');

    expect(mapRaceResult(lapped)).toMatchObject([{ position: 7, timeText: null }]);
  });
});

describe('mapQualifyingResult', () => {
  it('maps the recorded qualifying without points, laps and grid', () => {
    expect(qualifying).toHaveLength(19);
    expect(qualifying[0]).toMatchObject({
      driver: { jolpicaDriverId: 'russell' },
      team: { jolpicaConstructorId: 'mercedes' },
      position: 1,
      grid: null,
      points: 0,
      status: 'Finished',
      laps: null,
      timeText: null,
    });
  });

  it.each([
    { kind: 'reached Q3', position: 1, times: ['1:19.507', '1:18.934', '1:18.518'] },
    { kind: 'set no time in Q3', position: 10, times: ['1:20.495', '1:20.221', null] },
    { kind: 'was eliminated in Q2', position: 11, times: ['1:21.024', '1:20.303', null] },
    { kind: 'was eliminated in Q1', position: 17, times: ['1:21.969', null, null] },
  ])('maps the times of a driver who $kind', ({ position, times }) => {
    const row = qualifying.find((candidate) => candidate.position === position);

    expect([row?.q1, row?.q2, row?.q3]).toEqual(times);
  });
});

describe('season lists', () => {
  it('maps the recorded drivers, reserve drivers without a number included', async () => {
    const drivers = mapSeasonDrivers(
      seasonDriversSchema.parse(await loadFixture('drivers-2026.json')),
    );

    expect(drivers).toHaveLength(37);
    expect(drivers.filter(({ permanentNumber }) => permanentNumber === null)).toEqual([
      {
        jolpicaDriverId: 'paul_aron',
        code: 'ARO',
        permanentNumber: null,
        givenName: 'Paul',
        familyName: 'Aron',
        nationality: 'Estonian',
      },
      {
        jolpicaDriverId: 'colton_herta',
        code: 'HER',
        permanentNumber: null,
        givenName: 'Colton',
        familyName: 'Herta',
        nationality: 'American',
      },
    ]);
  });

  it('leaves out a driver listed with a name only', () => {
    // Two entries as recorded in the 2025 list.
    const Drivers = [
      { driverId: 'felipe_drugovich', givenName: 'Felipe', familyName: 'Drugovich' },
      {
        driverId: 'paul_aron',
        code: 'ARO',
        givenName: 'Paul',
        familyName: 'Aron',
        nationality: 'Estonian',
      },
    ];
    const response = seasonDriversSchema.parse({
      MRData: { total: '2', DriverTable: { Drivers } },
    });

    expect(mapSeasonDrivers(response).map(({ jolpicaDriverId }) => jolpicaDriverId)).toEqual([
      'paul_aron',
    ]);
  });

  it('maps the recorded constructors', async () => {
    const constructors = mapSeasonConstructors(
      seasonConstructorsSchema.parse(await loadFixture('constructors-2026.json')),
    );

    expect(constructors).toHaveLength(11);
    expect(constructors[0]).toEqual({
      jolpicaConstructorId: 'alpine',
      name: 'Alpine F1 Team',
      nationality: 'French',
    });
  });

  it('knows every driver and constructor of the recorded results', async () => {
    const drivers = mapSeasonDrivers(
      seasonDriversSchema.parse(await loadFixture('drivers-2026.json')),
    );
    const constructors = mapSeasonConstructors(
      seasonConstructorsSchema.parse(await loadFixture('constructors-2026.json')),
    );

    for (const { driver, team } of [...race, ...sprint, ...qualifying]) {
      expect(drivers).toContainEqual(driver);
      expect(constructors).toContainEqual(team);
    }
  });
});
