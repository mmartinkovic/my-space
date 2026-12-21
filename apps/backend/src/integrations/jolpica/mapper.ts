import type { f1SessionTypeEnum } from '../../db/schema/index.ts';
import type {
  JolpicaCircuitWinners,
  JolpicaConstructor,
  JolpicaDriver,
  JolpicaQualifyingResultRow,
  JolpicaRace,
  JolpicaRaceResultRow,
  JolpicaSeasonConstructors,
  JolpicaSeasonDrivers,
  JolpicaSeasonSchedule,
  JolpicaSessionStart,
  JolpicaWonRace,
} from './schemas.ts';

export type F1SessionType = (typeof f1SessionTypeEnum.enumValues)[number];

export type ScheduledCircuit = {
  readonly jolpicaCircuitId: string;
  readonly name: string;
  readonly locality: string;
  readonly country: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly wikiUrl: string;
};

export type ScheduledSession = {
  readonly type: F1SessionType;
  readonly startsAt: Date;
  /** Estimated from the session type; replaced when results arrive. */
  readonly endsAt: Date;
};

export type ScheduledWeekend = {
  readonly season: number;
  readonly round: number;
  readonly name: string;
  readonly circuit: ScheduledCircuit;
  /** A sprint weekend has Sprint Qualifying and a Sprint instead of FP2 and FP3. */
  readonly isSprint: boolean;
  /** Sorted by start. Sessions whose time is not published yet are left out. */
  readonly sessions: readonly ScheduledSession[];
};

export type RaceWinner = {
  readonly jolpicaDriverId: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly jolpicaConstructorId: string;
  readonly constructorName: string;
};

/** A past race at a circuit. It is a result: apply the spoiler rule before showing it. */
export type WonRace = {
  readonly season: number;
  readonly round: number;
  readonly raceName: string;
  /** Local calendar date of the race, `YYYY-MM-DD`. */
  readonly date: string;
  readonly laps: number;
  /** One driver, or two who shared the winning car (1951, 1956 and 1957). */
  readonly winners: readonly [RaceWinner, ...RaceWinner[]];
};

export type F1Driver = {
  readonly jolpicaDriverId: string;
  /** Three letters, e.g. `VER`; `null` = the source has none. */
  readonly code: string | null;
  /** `null` = the source has none, e.g. for some reserve drivers. */
  readonly permanentNumber: number | null;
  readonly givenName: string;
  readonly familyName: string;
  readonly nationality: string;
};

export type F1Constructor = {
  readonly jolpicaConstructorId: string;
  readonly name: string;
  readonly nationality: string;
};

/**
 * One driver in the classification of a session, with the columns of `f1_session_result`. It is a
 * result: apply the spoiler rule before showing it.
 */
export type F1ResultRow = {
  readonly driver: F1Driver;
  /** The constructor the driver drove for in this session. */
  readonly team: F1Constructor;
  /** `null` = not classified. A classified driver can still have the status `Retired`. */
  readonly position: number | null;
  /** `null` = no starting grid known, e.g. in qualifying. */
  readonly grid: number | null;
  /** 0 in sessions that award no points. */
  readonly points: number;
  /** In the words of Jolpica: `Finished`, `Lapped`, `Retired`, `Did not start`, `Disqualified`. */
  readonly status: string;
  /** `null` = not reported, e.g. in qualifying. */
  readonly laps: number | null;
  /** Time of the winner, or the gap to the winner in time or laps; `null` = none. */
  readonly timeText: string | null;
  /** Best lap in each qualifying segment; `null` = no time or not a qualifying. */
  readonly q1: string | null;
  readonly q2: string | null;
  readonly q3: string | null;
};

/** Estimated session lengths for `ends_at` (features/f1.md §1). */
export const estimatedSessionMinutes = {
  fp1: 60,
  fp2: 60,
  fp3: 60,
  sprint_qualifying: 45,
  sprint: 60,
  qualifying: 60,
  race: 120,
} as const satisfies Record<F1SessionType, number>;

const minuteMs = 60_000;

const toSession = (
  type: F1SessionType,
  start: JolpicaSessionStart | undefined,
): ScheduledSession | undefined => {
  if (start?.time === undefined) {
    return undefined;
  }
  const startsAt = new Date(`${start.date}T${start.time}`);
  const endsAt = new Date(startsAt.getTime() + estimatedSessionMinutes[type] * minuteMs);
  return { type, startsAt, endsAt };
};

const toWeekend = (race: JolpicaRace): ScheduledWeekend => {
  const { Circuit: circuit } = race;
  const sessions = [
    toSession('fp1', race.FirstPractice),
    toSession('fp2', race.SecondPractice),
    toSession('fp3', race.ThirdPractice),
    toSession('sprint_qualifying', race.SprintQualifying),
    toSession('sprint', race.Sprint),
    toSession('qualifying', race.Qualifying),
    toSession('race', race),
  ]
    .filter((session) => session !== undefined)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return {
    season: race.season,
    round: race.round,
    name: race.raceName,
    circuit: {
      jolpicaCircuitId: circuit.circuitId,
      name: circuit.circuitName,
      locality: circuit.Location.locality,
      country: circuit.Location.country,
      latitude: circuit.Location.lat,
      longitude: circuit.Location.long,
      wikiUrl: circuit.url,
    },
    isSprint: race.Sprint !== undefined,
    sessions,
  };
};

/** Maps a season schedule to race weekends in round order. */
export const mapSeasonSchedule = (schedule: JolpicaSeasonSchedule): readonly ScheduledWeekend[] =>
  schedule.MRData.RaceTable.Races.map(toWeekend).sort((a, b) => a.round - b.round);

const toWinner = ({ Driver, Constructor }: JolpicaWonRace['Results'][number]): RaceWinner => ({
  jolpicaDriverId: Driver.driverId,
  givenName: Driver.givenName,
  familyName: Driver.familyName,
  jolpicaConstructorId: Constructor.constructorId,
  constructorName: Constructor.name,
});

const toWonRace = (race: JolpicaWonRace): WonRace => {
  const [first, ...others] = race.Results;
  return {
    season: race.season,
    round: race.round,
    raceName: race.raceName,
    date: race.date,
    laps: first.laps,
    winners: [toWinner(first), ...others.map(toWinner)],
  };
};

/** Maps the winners at a circuit to its races, newest first. */
export const mapCircuitWinners = (response: JolpicaCircuitWinners): readonly WonRace[] =>
  response.MRData.RaceTable.Races.map(toWonRace).sort(
    (a, b) => b.season - a.season || b.round - a.round,
  );

const toDriver = (driver: JolpicaDriver): F1Driver => ({
  jolpicaDriverId: driver.driverId,
  code: driver.code ?? null,
  permanentNumber: driver.permanentNumber ?? null,
  givenName: driver.givenName,
  familyName: driver.familyName,
  nationality: driver.nationality,
});

const toConstructor = (constructor: JolpicaConstructor): F1Constructor => ({
  jolpicaConstructorId: constructor.constructorId,
  name: constructor.name,
  nationality: constructor.nationality,
});

/**
 * Maps the driver list of a season, which includes the reserve drivers of practice sessions. A
 * driver without a nationality is left out: `f1_driver` needs one, and such an entry has no code
 * either, so no result could be matched to it.
 */
export const mapSeasonDrivers = (response: JolpicaSeasonDrivers): readonly F1Driver[] =>
  response.MRData.DriverTable.Drivers.flatMap(({ nationality, ...driver }) =>
    nationality === undefined ? [] : [toDriver({ ...driver, nationality })],
  );

export const mapSeasonConstructors = (
  response: JolpicaSeasonConstructors,
): readonly F1Constructor[] => response.MRData.ConstructorTable.Constructors.map(toConstructor);

const isClassified = ({ positionText }: JolpicaRaceResultRow): boolean =>
  /^\d+$/.test(positionText);

/**
 * The time of a lapped driver is the gap at the finish line without the missing laps (`+4.593` one
 * lap down), so the laps behind the winner are shown instead.
 */
const toTimeText = (row: JolpicaRaceResultRow, winnerLaps: number | undefined): string | null => {
  if (!isClassified(row)) {
    return null;
  }
  if (row.status !== 'Lapped') {
    return row.Time?.time ?? null;
  }
  const lapsBehind = winnerLaps === undefined ? 0 : winnerLaps - row.laps;
  if (lapsBehind < 1) {
    return null;
  }
  return lapsBehind === 1 ? '+1 LAP' : `+${String(lapsBehind)} LAPS`;
};

/** Maps the rows of a race or sprint, in the order of the source. */
export const mapRaceResult = (rows: readonly JolpicaRaceResultRow[]): readonly F1ResultRow[] => {
  const winnerLaps = rows.find(({ position }) => position === 1)?.laps;
  return rows.map((row) => ({
    driver: toDriver(row.Driver),
    team: toConstructor(row.Constructor),
    position: isClassified(row) ? row.position : null,
    grid: row.grid,
    points: row.points,
    status: row.status,
    laps: row.laps,
    timeText: toTimeText(row, winnerLaps),
    q1: null,
    q2: null,
    q3: null,
  }));
};

/** Maps the rows of a qualifying, in the order of the source, which sends no status for them. */
export const mapQualifyingResult = (
  rows: readonly JolpicaQualifyingResultRow[],
): readonly F1ResultRow[] =>
  rows.map((row) => ({
    driver: toDriver(row.Driver),
    team: toConstructor(row.Constructor),
    position: row.position,
    grid: null,
    points: 0,
    status: 'Finished',
    laps: null,
    timeText: null,
    q1: row.Q1,
    q2: row.Q2,
    q3: row.Q3,
  }));
