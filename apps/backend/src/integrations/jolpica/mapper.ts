import type { f1SessionTypeEnum } from '../../db/schema/index.ts';
import type {
  JolpicaCircuitWinners,
  JolpicaRace,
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
