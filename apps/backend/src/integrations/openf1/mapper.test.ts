import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  type F1SessionType,
  findOpenF1Session,
  mapDrivers,
  mapLaps,
  mapLocations,
  mapSessionResult,
  mapSessions,
  mapStints,
  type OpenF1Session,
} from './mapper.ts';
import {
  driversSchema,
  lapsSchema,
  locationsSchema,
  sessionResultSchema,
  sessionsSchema,
  stintsSchema,
} from './schemas.ts';

const readFixture = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));

const sessions2026 = mapSessions(sessionsSchema.parse(await readFixture('sessions-2026.json')));
const raceResult = sessionResultSchema.parse(await readFixture('session-result-race.json'));
const qualifyingResult = sessionResultSchema.parse(
  await readFixture('session-result-qualifying.json'),
);
const sprintResult = sessionResultSchema.parse(await readFixture('session-result-sprint.json'));
const qualifyingLaps = lapsSchema.parse(await readFixture('laps-qualifying.json'));
const raceStints = stintsSchema.parse(await readFixture('stints-race.json'));
const raceDrivers = driversSchema.parse(await readFixture('drivers-race.json'));
const lapLocations = locationsSchema.parse(await readFixture('location-lap.json'));

describe('mapSessions', () => {
  it('keeps the tracked sessions of the season in start order', () => {
    // 131 sessions, of which 6 are pre-season testing days.
    expect(sessions2026).toHaveLength(125);
    expect(sessions2026[0]).toEqual({
      sessionKey: 11227,
      meetingKey: 1279,
      type: 'fp1',
      startsAt: new Date('2026-03-06T01:30:00Z'),
      endsAt: new Date('2026-03-06T02:30:00Z'),
      isCancelled: false,
    });
    const starts = sessions2026.map(({ startsAt }) => startsAt.getTime());
    expect(starts).toEqual(starts.toSorted((a, b) => a - b));
  });

  it('counts the sessions per type, cancelled rounds included', () => {
    const count = (type: F1SessionType) =>
      sessions2026.filter((session) => session.type === type).length;

    expect({
      fp1: count('fp1'),
      fp2: count('fp2'),
      fp3: count('fp3'),
      sprint_qualifying: count('sprint_qualifying'),
      sprint: count('sprint'),
      qualifying: count('qualifying'),
      race: count('race'),
      cancelled: sessions2026.filter(({ isCancelled }) => isCancelled).length,
    }).toEqual({
      fp1: 25,
      fp2: 19,
      fp3: 19,
      sprint_qualifying: 6,
      sprint: 6,
      qualifying: 25,
      race: 25,
      cancelled: 10,
    });
  });
});

describe('findOpenF1Session', () => {
  // Session starts as Jolpica publishes them for 2026 (DATA-SOURCES.md §3).
  it.each<{
    readonly name: string;
    readonly type: F1SessionType;
    readonly startsAt: string;
    readonly sessionKey: number | undefined;
  }>([
    { name: 'Australian race', type: 'race', startsAt: '2026-03-08T04:00:00Z', sessionKey: 11234 },
    {
      name: 'Miami race, 3 h later at Jolpica',
      type: 'race',
      startsAt: '2026-05-03T20:00:00Z',
      sessionKey: 11280,
    },
    {
      name: 'Miami sprint qualifying',
      type: 'sprint_qualifying',
      startsAt: '2026-05-01T20:30:00Z',
      sessionKey: 11271,
    },
    { name: 'Miami sprint', type: 'sprint', startsAt: '2026-05-02T16:00:00Z', sessionKey: 11275 },
    {
      name: 'Malaysian race, listed under Bahrain at OpenF1',
      type: 'race',
      startsAt: '2026-10-04T07:00:00Z',
      sessionKey: 11731,
    },
    {
      name: 'Las Vegas FP1, at 00:30 UTC on the day after the local date',
      type: 'fp1',
      startsAt: '2026-11-20T00:30:00Z',
      sessionKey: 11413,
    },
    {
      name: 'Abu Dhabi qualifying',
      type: 'qualifying',
      startsAt: '2026-12-05T14:00:00Z',
      sessionKey: 11432,
    },
    {
      name: 'a start 24 h off',
      type: 'race',
      startsAt: '2026-12-07T13:00:00Z',
      sessionKey: 11436,
    },
    {
      name: 'a start more than 24 h off',
      type: 'race',
      startsAt: '2026-12-07T13:00:01Z',
      sessionKey: undefined,
    },
    {
      name: 'the cancelled Bahrain race',
      type: 'race',
      startsAt: '2026-04-12T15:00:00Z',
      sessionKey: undefined,
    },
    {
      name: 'a session type the weekend does not have',
      type: 'fp2',
      startsAt: '2026-05-01T20:30:00Z',
      sessionKey: undefined,
    },
  ])('maps the $name', ({ type, startsAt, sessionKey }) => {
    expect(
      findOpenF1Session({ sessions: sessions2026, type, startsAt: new Date(startsAt) })?.sessionKey,
    ).toBe(sessionKey);
  });

  it('takes the closest start when two are within the tolerance', () => {
    const session = (sessionKey: number, startsAt: string): OpenF1Session => ({
      sessionKey,
      meetingKey: 1,
      type: 'qualifying',
      startsAt: new Date(startsAt),
      endsAt: new Date(startsAt),
      isCancelled: false,
    });
    const sessions = [session(1, '2026-06-01T10:00:00Z'), session(2, '2026-06-01T20:00:00Z')];

    expect(
      findOpenF1Session({
        sessions,
        type: 'qualifying',
        startsAt: new Date('2026-06-01T16:00:00Z'),
      })?.sessionKey,
    ).toBe(2);
  });
});

describe('mapSessionResult', () => {
  it('maps a race with lapped and retired drivers', () => {
    const rows = mapSessionResult(raceResult);

    expect(rows).toHaveLength(22);
    expect(rows[0]).toEqual({
      driverNumber: 3,
      position: 1,
      retirement: 'none',
      laps: 58,
      points: 25,
      timing: {
        kind: 'overall',
        time: { durationSeconds: 5256.635, gapToLeader: { kind: 'seconds', seconds: 0 } },
      },
    });
    expect(rows.find(({ driverNumber }) => driverNumber === 55)?.timing).toEqual({
      kind: 'overall',
      time: { durationSeconds: null, gapToLeader: { kind: 'laps', laps: 1 } },
    });
    expect(rows.find(({ driverNumber }) => driverNumber === 11)?.timing).toEqual({
      kind: 'overall',
      time: { durationSeconds: null, gapToLeader: { kind: 'laps', laps: 2 } },
    });
    expect(
      rows.slice(-3).map(({ driverNumber, position, retirement, points }) => ({
        driverNumber,
        position,
        retirement,
        points,
      })),
    ).toEqual(
      [5, 77, 41].map((driverNumber) => ({
        driverNumber,
        position: null,
        retirement: 'dnf',
        points: 0,
      })),
    );
  });

  it('maps qualifying segments and a position that is not a number', () => {
    const rows = mapSessionResult(qualifyingResult);

    expect(rows[0]).toEqual({
      driverNumber: 3,
      position: 1,
      retirement: 'none',
      laps: 15,
      points: null,
      timing: {
        kind: 'segments',
        segments: [
          { durationSeconds: 93.241, gapToLeader: { kind: 'seconds', seconds: 0.812 } },
          { durationSeconds: 91.639, gapToLeader: { kind: 'seconds', seconds: 0.11 } },
          { durationSeconds: 91.373, gapToLeader: { kind: 'seconds', seconds: 0 } },
        ],
      },
    });
    expect(rows.find(({ driverNumber }) => driverNumber === 27)?.timing).toMatchObject({
      segments: [{}, {}, { durationSeconds: null, gapToLeader: null }],
    });
    // OpenF1 sends `"position": "RT"` for this driver.
    expect(rows.at(-1)).toMatchObject({ driverNumber: 6, position: null, retirement: 'none' });
  });

  it('maps the worst retirement flag of a sprint', () => {
    const byDriver = new Map(mapSessionResult(sprintResult).map((row) => [row.driverNumber, row]));

    expect(byDriver.get(1)).toMatchObject({ position: 1, points: 8, retirement: 'none' });
    expect(byDriver.get(27)).toMatchObject({ position: null, laps: 0, retirement: 'dns' });
    expect(byDriver.get(5)).toMatchObject({ position: null, laps: null, retirement: 'dsq' });
  });

  it('puts classified drivers first in finishing order', () => {
    const rows = mapSessionResult(raceResult.toReversed());

    expect(rows.map(({ position }) => position)).toEqual([
      ...Array.from({ length: 19 }, (_, index) => index + 1),
      null,
      null,
      null,
    ]);
  });
});

describe('mapLaps', () => {
  it('maps the laps of a driver in lap order', () => {
    const laps = mapLaps(qualifyingLaps.toReversed());

    expect(laps.map(({ lapNumber }) => lapNumber)).toEqual(
      Array.from({ length: 15 }, (_, index) => index + 1),
    );
    expect(laps[10]).toEqual({
      lapNumber: 11,
      startsAt: new Date('2026-10-10T14:19:02.216Z'),
      durationSeconds: 91.373,
      sectorSeconds: [27.002, 38.531, 25.84],
      isPitOutLap: false,
    });
    expect(laps.filter(({ isPitOutLap }) => isPitOutLap).map(({ lapNumber }) => lapNumber)).toEqual(
      [1, 4, 7, 10, 13],
    );
  });

  it('keeps laps without a time', () => {
    expect(mapLaps(qualifyingLaps).at(-1)).toEqual({
      lapNumber: 15,
      startsAt: new Date('2026-10-10T14:31:08.060Z'),
      durationSeconds: null,
      sectorSeconds: [39.46, 50.405, null],
      isPitOutLap: false,
    });
  });

  it('keeps a lap without a start', () => {
    const [lap] = mapLaps(qualifyingLaps.slice(0, 1).map((row) => ({ ...row, date_start: null })));

    expect(lap).toMatchObject({ lapNumber: 1, startsAt: null });
  });
});

describe('mapStints', () => {
  it('maps the stints by driver in the order they were driven', () => {
    const stints = mapStints(raceStints.toReversed());

    expect(stints.filter(({ driverNumber }) => driverNumber === 3)).toEqual([
      {
        driverNumber: 3,
        stintNumber: 1,
        lapStart: 1,
        lapEnd: 14,
        compound: 'soft',
        tyreAgeAtStart: 3,
      },
      {
        driverNumber: 3,
        stintNumber: 2,
        lapStart: 15,
        lapEnd: 34,
        compound: 'medium',
        tyreAgeAtStart: 0,
      },
      {
        driverNumber: 3,
        stintNumber: 3,
        lapStart: 35,
        lapEnd: 58,
        compound: 'soft',
        tyreAgeAtStart: 0,
      },
    ]);
    const drivers = stints.map(({ driverNumber }) => driverNumber);
    expect(drivers).toEqual(drivers.toSorted((a, b) => a - b));
  });

  it('leaves out tyres changed before they did a lap', () => {
    // Driver 77 in the 2026 race with session key 11299.
    const rows = stintsSchema.parse([
      {
        session_key: 11299,
        stint_number: 1,
        driver_number: 77,
        lap_start: 1,
        lap_end: 0,
        compound: 'SOFT',
        tyre_age_at_start: 0,
      },
      {
        session_key: 11299,
        stint_number: 2,
        driver_number: 77,
        lap_start: 1,
        lap_end: 15,
        compound: 'MEDIUM',
        tyre_age_at_start: 0,
      },
    ]);

    expect(mapStints(rows)).toMatchObject([
      { stintNumber: 2, lapStart: 1, lapEnd: 15, compound: 'medium' },
    ]);
  });

  it.each([
    { compound: 'SOFT', expected: 'soft' },
    { compound: 'MEDIUM', expected: 'medium' },
    { compound: 'HARD', expected: 'hard' },
    { compound: 'INTERMEDIATE', expected: 'intermediate' },
    { compound: 'WET', expected: 'wet' },
    { compound: 'UNKNOWN', expected: 'unknown' },
    { compound: 'HYPERSOFT', expected: 'unknown' },
    { compound: null, expected: 'unknown' },
  ])('maps the compound $compound to $expected', ({ compound, expected }) => {
    const [stint] = mapStints(raceStints.slice(0, 1).map((row) => ({ ...row, compound })));

    expect(stint?.compound).toBe(expected);
  });
});

describe('mapDrivers', () => {
  it('maps the drivers sorted by number', () => {
    const drivers = mapDrivers(raceDrivers.toReversed());

    expect(drivers).toHaveLength(22);
    expect(drivers.slice(0, 2)).toEqual([
      {
        driverNumber: 1,
        code: 'NOR',
        firstName: 'Lando',
        lastName: 'Norris',
        teamName: 'McLaren',
        teamColour: '#F47600',
      },
      {
        driverNumber: 3,
        code: 'VER',
        firstName: 'Max',
        lastName: 'Verstappen',
        teamName: 'Red Bull Racing',
        teamColour: '#4781D7',
      },
    ]);
  });

  it.each([null, '', 'red', '4781D7;x'])('drops the invalid team colour %j', (colour) => {
    const [driver] = mapDrivers(
      raceDrivers.slice(0, 1).map((row) => ({ ...row, team_colour: colour })),
    );

    expect(driver?.teamColour).toBeNull();
  });
});

describe('mapLocations', () => {
  it('maps the positions of one lap in time order', () => {
    const locations = mapLocations(lapLocations.toReversed());

    expect(locations).toHaveLength(347);
    expect(locations[0]).toEqual({ at: new Date('2026-10-10T14:19:02.497Z'), x: 1005, y: -164 });
    expect(locations.at(-1)).toEqual({
      at: new Date('2026-10-10T14:20:33.416Z'),
      x: 1058,
      y: -487,
    });
  });
});
