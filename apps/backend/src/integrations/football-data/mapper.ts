import type { eventStatusEnum } from '../../db/schema/index.ts';
import type {
  FootballCompetition,
  FootballDataMatch,
  FootballDataMatches,
  FootballDataScore,
  FootballDataTeam,
  FootballDataTeams,
} from './schemas.ts';

type EventStatus = (typeof eventStatusEnum.enumValues)[number];

export type FootballTeam = {
  readonly footballDataId: number;
  readonly name: string;
  readonly shortName: string;
  /** Short code of up to three letters, e.g. `LIV`. */
  readonly tla: string;
};

export type Goals = { readonly home: number; readonly away: number };

/** A result: apply the spoiler rule before showing it. */
export type FootballScore = Goals & {
  readonly duration: FootballDataScore['duration'];
  /** Goals of the penalty shootout, which `home` and `away` do not include. */
  readonly penalties: Goals | null;
};

export type FootballFixture = {
  readonly footballDataId: number;
  readonly competition: FootballCompetition;
  /** Start year, e.g. 2026 for 2026/27. */
  readonly season: number;
  readonly stage: string;
  /** Round of a league or league phase; `null` in knockout stages. */
  readonly matchday: number | null;
  readonly kickoffAt: Date;
  /** `false` while only the date is set: `kickoffAt` is then midnight UTC of that day. */
  readonly isKickoffTimeKnown: boolean;
  readonly status: EventStatus;
  readonly homeTeam: FootballTeam;
  readonly awayTeam: FootballTeam;
  /** `null` until the match has a score. */
  readonly score: FootballScore | null;
};

const eventStatusByProviderStatus = {
  SCHEDULED: 'scheduled',
  TIMED: 'scheduled',
  IN_PLAY: 'live',
  PAUSED: 'live',
  EXTRA_TIME: 'live',
  PENALTY_SHOOTOUT: 'live',
  // Interrupted, not called off: as `live` it stays in the polling window until it is decided.
  SUSPENDED: 'live',
  FINISHED: 'finished',
  AWARDED: 'finished',
  POSTPONED: 'postponed',
  CANCELLED: 'cancelled',
} as const satisfies Record<FootballDataMatch['status'], EventStatus>;

/** Elsewhere `matchday` is the leg of a two-legged tie, not a round. */
const stagesWithRounds: ReadonlySet<string> = new Set(['REGULAR_SEASON', 'LEAGUE_STAGE']);

const toTeam = ({ id, name, shortName, tla }: FootballDataTeam): FootballTeam => ({
  footballDataId: id,
  name,
  shortName,
  tla,
});

const toScore = (score: FootballDataScore): FootballScore | null => {
  const { duration, fullTime, regularTime, extraTime, penalties } = score;
  if (fullTime === null) {
    return null;
  }
  if (duration === 'PENALTY_SHOOTOUT' && regularTime && extraTime) {
    return {
      home: regularTime.home + extraTime.home,
      away: regularTime.away + extraTime.away,
      duration,
      penalties: penalties ?? null,
    };
  }
  return { ...fullTime, duration, penalties: null };
};

const toFixture = (match: FootballDataMatch): FootballFixture | undefined => {
  const { homeTeam, awayTeam } = match;
  if (homeTeam === null || awayTeam === null) {
    return undefined;
  }
  return {
    footballDataId: match.id,
    competition: match.competition.code,
    season: Number(match.season.startDate.slice(0, 4)),
    stage: match.stage,
    matchday: stagesWithRounds.has(match.stage) ? match.matchday : null,
    kickoffAt: new Date(match.utcDate),
    isKickoffTimeKnown: match.status !== 'SCHEDULED',
    status: eventStatusByProviderStatus[match.status],
    homeTeam: toTeam(homeTeam),
    awayTeam: toTeam(awayTeam),
    score: toScore(match.score),
  };
};

/** Maps matches in kickoff order. Matches whose teams are not known yet are left out. */
export const mapMatches = ({ matches }: FootballDataMatches): readonly FootballFixture[] =>
  matches
    .map(toFixture)
    .filter((fixture) => fixture !== undefined)
    .sort(
      (a, b) =>
        a.kickoffAt.getTime() - b.kickoffAt.getTime() || a.footballDataId - b.footballDataId,
    );

export const mapTeams = ({ teams }: FootballDataTeams): readonly FootballTeam[] =>
  teams.map(toTeam);
