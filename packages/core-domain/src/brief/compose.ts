import type { EventStatus } from '../football/polling.ts';
import { resolveResultVisibility, type ResultVisibility } from '../spoiler/spoiler.ts';
import { addLocalDays, localDateOf } from '../time/zone.ts';

const MS_PER_HOUR = 60 * 60 * 1000;

/** Forecasts older than this are not shown (features/morning-brief.md "Rules"). */
const MAX_FORECAST_AGE_MS = 6 * MS_PER_HOUR;
const UPCOMING_DAYS = 7;
const MAX_UPCOMING_DEADLINES = 5;
const PODIUM_PLACES = 3;

/** Our `sport` enum (DATA-MODEL.md "Enums"). */
type Sport = 'football' | 'f1';

/** The cached forecast of one location; temperatures in °C, `min`–`max` of the brief's day. */
export type BriefForecast = {
  fetchedAt: Date;
  temperature: number;
  /** WMO weather interpretation code (DATA-SOURCES.md §1). */
  weatherCode: number;
  minTemperature: number;
  maxTemperature: number;
  /** Highest precipitation probability of the day in percent; `null` = not in the forecast. */
  precipitationProbability: number | null;
};

export type BriefLocation = {
  name: string;
  isPrimary: boolean;
  showInBrief: boolean;
  sortOrder: number;
  /** `null` while no forecast has been cached for the location. */
  forecast: BriefForecast | null;
};

export type BriefDeadline = {
  id: string;
  title: string;
  /** Code of the subject, e.g. `PRPR`; `null` = no subject. */
  subjectCode: string | null;
  dueAt: Date;
  priority: 'low' | 'medium' | 'high';
};

type FootballMatch = {
  kind: 'football_match';
  id: string;
  startsAt: Date;
  homeTeam: string;
  awayTeam: string;
  /** Competition name, e.g. `Premier League`. */
  competition: string;
  /** The Premier League headline match of the round. */
  isHeadline: boolean;
};

type F1Session = {
  kind: 'f1_session';
  id: string;
  startsAt: Date;
  /** Race weekend name, e.g. `Monaco Grand Prix`. */
  weekend: string;
  sessionType: 'fp1' | 'fp2' | 'fp3' | 'sprint_qualifying' | 'sprint' | 'qualifying' | 'race';
};

/** Schedule facts of a sport event. They never hold a result. */
export type BriefEvent = FootballMatch | F1Session;

type MatchScore = {
  home: number;
  away: number;
  /** `football_match.score_duration` (DATA-MODEL.md). */
  duration: 'REGULAR' | 'EXTRA_TIME' | 'PENALTY_SHOOTOUT';
};

type ClassifiedDriver = {
  /** `null` = not classified. */
  position: number | null;
  driver: string;
};

type EventState = {
  isFollowed: boolean;
  status: EventStatus;
  finishedAt: Date | null;
  /** When the owner marked the event watched; `null` when not watched. */
  watchedAt: Date | null;
};

/** A stored event with its raw result; `composeBrief` decides what of it may be shown. */
export type BriefEventCandidate = EventState &
  (
    | (FootballMatch & { score: MatchScore | null })
    | (F1Session & { classification: readonly ClassifiedDriver[] })
  );

/** What may be told about a finished event. A hidden result holds nothing of the result itself. */
export type BriefResult =
  | { kind: 'hidden'; event: BriefEvent; revealsAt: Date }
  | { kind: 'score'; event: FootballMatch; score: MatchScore }
  | { kind: 'podium'; event: F1Session; drivers: readonly string[] }
  /** Finished and visible, but the provider has not delivered the result. */
  | { kind: 'missing'; event: BriefEvent };

export type BriefWeather =
  | { kind: 'unavailable' }
  | {
      kind: 'available';
      /** Primary location first; `forecast` is `null` where there is no fresh one. */
      locations: readonly { name: string; isPrimary: boolean; forecast: BriefForecast | null }[];
    };

export type BriefDeadlines = {
  dueToday: readonly BriefDeadline[];
  overdue: readonly BriefDeadline[];
  /** At most five deadlines of the next seven days. */
  upcoming: readonly BriefDeadline[];
  /** Deadlines of the next seven days left out of `upcoming`. */
  moreUpcoming: number;
};

/** The content of a morning brief. A section that would be empty is `null`. */
export type Brief = {
  /** Calendar date of the brief, `YYYY-MM-DD`. */
  localDate: string;
  weather: BriefWeather | null;
  deadlines: BriefDeadlines | null;
  todaySport: { events: readonly BriefEvent[]; mayBeOutdated: boolean } | null;
  yesterdayResults: readonly BriefResult[] | null;
};

export type ComposeBriefQuery = {
  /** When the brief was generated: decides its day, what is overdue and the forecast age. */
  generatedAt: Date;
  /** The current time: decides which results the spoiler rule shows. Same as or after `generatedAt`. */
  now: Date;
  /** IANA zone name, e.g. `Europe/Bratislava`. */
  zone: string;
  locations: readonly BriefLocation[];
  /** Open deadlines; those outside the brief's window are left out. */
  deadlines: readonly BriefDeadline[];
  /** Sport events around the day; unfollowed ones and those of other days are left out. */
  events: readonly BriefEventCandidate[];
  /** Sports whose data source is failing, so that the schedule comes from an old sync. */
  outdatedSports: readonly Sport[];
  spoiler: {
    enabled: Readonly<Record<Sport, boolean>>;
    /** `spoiler_auto_reveal_hours`. */
    autoRevealHours: number;
  };
};

const sportOfKind = {
  football_match: 'football',
  f1_session: 'f1',
} as const satisfies Record<BriefEvent['kind'], Sport>;

const priorityRank = { high: 0, medium: 1, low: 2 } as const;

const compareIds = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? -1 : Number(a.id > b.id);

const compareDeadlines = (a: BriefDeadline, b: BriefDeadline): number =>
  a.dueAt.getTime() - b.dueAt.getTime() ||
  priorityRank[a.priority] - priorityRank[b.priority] ||
  compareIds(a, b);

const compareEvents = (a: BriefEventCandidate, b: BriefEventCandidate): number =>
  a.startsAt.getTime() - b.startsAt.getTime() || compareIds(a, b);

const composeWeather = ({ locations, generatedAt }: ComposeBriefQuery): BriefWeather | null => {
  const shown = locations
    .filter(({ isPrimary, showInBrief }) => isPrimary || showInBrief)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder)
    .map(({ name, isPrimary, forecast }) => {
      const isFresh =
        forecast !== null &&
        generatedAt.getTime() - forecast.fetchedAt.getTime() <= MAX_FORECAST_AGE_MS;
      return { name, isPrimary, forecast: isFresh ? forecast : null };
    });
  if (shown.length === 0) {
    return null;
  }
  return shown.some(({ forecast }) => forecast !== null)
    ? { kind: 'available', locations: shown }
    : { kind: 'unavailable' };
};

const composeDeadlines = (
  { deadlines, generatedAt, zone }: ComposeBriefQuery,
  localDate: string,
): BriefDeadlines | null => {
  const lastDate = addLocalDays(localDate, UPCOMING_DAYS);
  const sorted = [...deadlines].sort(compareDeadlines);
  const overdue = sorted.filter(({ dueAt }) => dueAt < generatedAt);
  const ahead = sorted
    .filter(({ dueAt }) => dueAt >= generatedAt)
    .map((deadline) => ({ deadline, dueDate: localDateOf({ instant: deadline.dueAt, zone }) }));
  const dueToday = ahead
    .filter(({ dueDate }) => dueDate === localDate)
    .map(({ deadline }) => deadline);
  const nextDays = ahead
    .filter(({ dueDate }) => dueDate > localDate && dueDate <= lastDate)
    .map(({ deadline }) => deadline);
  if (overdue.length + dueToday.length + nextDays.length === 0) {
    return null;
  }
  const upcoming = nextDays.slice(0, MAX_UPCOMING_DEADLINES);
  return { dueToday, overdue, upcoming, moreUpcoming: nextDays.length - upcoming.length };
};

type FootballCandidate = Extract<BriefEventCandidate, { kind: 'football_match' }>;
type F1Candidate = Extract<BriefEventCandidate, { kind: 'f1_session' }>;

// These two copy the schedule facts one by one, so that a result can never slip through.
const toFootballMatch = (candidate: FootballCandidate): FootballMatch => {
  const { kind, id, startsAt, homeTeam, awayTeam, competition, isHeadline } = candidate;
  return { kind, id, startsAt, homeTeam, awayTeam, competition, isHeadline };
};

const toF1Session = (candidate: F1Candidate): F1Session => {
  const { kind, id, startsAt, weekend, sessionType } = candidate;
  return { kind, id, startsAt, weekend, sessionType };
};

const toBriefEvent = (candidate: BriefEventCandidate): BriefEvent =>
  candidate.kind === 'football_match' ? toFootballMatch(candidate) : toF1Session(candidate);

const footballResult = (candidate: FootballCandidate): BriefResult => {
  const event = toFootballMatch(candidate);
  const { score } = candidate;
  return score === null ? { kind: 'missing', event } : { kind: 'score', event, score };
};

const f1Result = (candidate: F1Candidate): BriefResult => {
  const event = toF1Session(candidate);
  const drivers = candidate.classification
    .flatMap(({ position, driver }) => (position === null ? [] : [{ position, driver }]))
    .sort((a, b) => a.position - b.position)
    .slice(0, PODIUM_PLACES)
    .map(({ driver }) => driver);
  return drivers.length === 0 ? { kind: 'missing', event } : { kind: 'podium', event, drivers };
};

const visibilityOf = (
  event: BriefEventCandidate,
  { now, spoiler }: ComposeBriefQuery,
): ResultVisibility =>
  resolveResultVisibility({
    event,
    spoilerEnabledForSport: spoiler.enabled[sportOfKind[event.kind]],
    watchedAt: event.watchedAt,
    now,
    autoRevealHours: spoiler.autoRevealHours,
  });

const composeResult = (
  candidate: BriefEventCandidate,
  query: ComposeBriefQuery,
): BriefResult | null => {
  const visibility = visibilityOf(candidate, query);
  if (visibility.kind === 'not-finished') {
    return null;
  }
  if (visibility.kind === 'hidden') {
    return { kind: 'hidden', event: toBriefEvent(candidate), revealsAt: visibility.revealsAt };
  }
  return candidate.kind === 'football_match' ? footballResult(candidate) : f1Result(candidate);
};

const composeResults = (
  events: readonly BriefEventCandidate[],
  query: ComposeBriefQuery,
): BriefResult[] | null => {
  const results = events
    .map((event) => composeResult(event, query))
    .filter((result) => result !== null);
  return results.length === 0 ? null : results;
};

const composeTodaySport = (
  events: readonly BriefEventCandidate[],
  outdatedSports: readonly Sport[],
): Brief['todaySport'] => {
  const scheduled = events.filter(({ status }) => status !== 'postponed' && status !== 'cancelled');
  return scheduled.length === 0
    ? null
    : {
        events: scheduled.map(toBriefEvent),
        mayBeOutdated: scheduled.some(({ kind }) => outdatedSports.includes(sportOfKind[kind])),
      };
};

/**
 * The morning brief of the local day of `generatedAt` (features/morning-brief.md "Content").
 * Everything but the results depends on `generatedAt` only, so composing a stored brief again
 * later gives the same sections, with the results the spoiler rule allows at `now`.
 *
 * @throws RangeError for an unknown zone, an invalid instant or an invalid `autoRevealHours`.
 */
export const composeBrief = (query: ComposeBriefQuery): Brief => {
  const { generatedAt, zone, outdatedSports } = query;
  const localDate = localDateOf({ instant: generatedAt, zone });
  const followed = query.events.filter(({ isFollowed }) => isFollowed).sort(compareEvents);
  const eventsOn = (date: string): BriefEventCandidate[] =>
    followed.filter(({ startsAt }) => localDateOf({ instant: startsAt, zone }) === date);
  return {
    localDate,
    weather: composeWeather(query),
    deadlines: composeDeadlines(query, localDate),
    todaySport: composeTodaySport(eventsOn(localDate), outdatedSports),
    yesterdayResults: composeResults(eventsOn(addLocalDays(localDate, -1)), query),
  };
};

/** Whether the brief has nothing to say, so that it reads "Nothing scheduled today." */
export const isBriefEmpty = ({
  weather,
  deadlines,
  todaySport,
  yesterdayResults,
}: Brief): boolean =>
  (weather === null || weather.kind === 'unavailable') &&
  deadlines === null &&
  todaySport === null &&
  yesterdayResults === null;
