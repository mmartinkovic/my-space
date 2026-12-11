export type BigMatchReason = 'favourite_team' | 'round_headline';

/** A fixture of one Premier League matchday; ids are football-data.org integer ids. */
export type MatchdayFixture = {
  matchId: number;
  homeTeamId: number;
  awayTeamId: number;
  kickoffAt: Date;
};

/** One row of the table before the matchday (after matchday N−1, or last season's final table). */
export type StandingPosition = {
  teamId: number;
  position: number;
};

export type MainMatchesQuery = {
  fixtures: readonly MatchdayFixture[];
  /** Favourite teams (Liverpool in the PL); their matches are never the headline. */
  favouriteTeamIds: readonly number[];
  /** Configurable top-listed teams (default LIV, MUN, MCI, CHE, TOT, ARS). */
  topListedTeamIds: readonly number[];
  standings: readonly StandingPosition[];
  /** How many of the highest-placed teams outside `topListedTeamIds` join the big set. */
  extraTopCount: number;
};

export type MainMatch = {
  matchId: number;
  reason: BigMatchReason;
};

type RankedFixture = MatchdayFixture & {
  positionSum: number;
  bestPosition: number;
};

/**
 * Effective table position per team: standings rows in position order (ties by team id), then
 * every fixture team missing from the standings (promoted teams on matchday 1), by team id.
 */
const rankTeams = (
  standings: readonly StandingPosition[],
  fixtures: readonly MatchdayFixture[],
): Map<number, number> => {
  const ranked = [...standings]
    .sort((a, b) => a.position - b.position || a.teamId - b.teamId)
    .map(({ teamId }) => teamId);
  const known = new Set(ranked);
  const missing = [
    ...new Set(fixtures.flatMap(({ homeTeamId, awayTeamId }) => [homeTeamId, awayTeamId])),
  ]
    .filter((teamId) => !known.has(teamId))
    .sort((a, b) => a - b);
  return new Map([...ranked, ...missing].map((teamId, index) => [teamId, index + 1]));
};

const positionOf = (ranks: ReadonlyMap<number, number>, teamId: number): number =>
  ranks.get(teamId) ?? Number.POSITIVE_INFINITY;

const buildBigSet = (
  ranks: ReadonlyMap<number, number>,
  topListedTeamIds: readonly number[],
  extraTopCount: number,
): Set<number> => {
  const topListed = new Set(topListedTeamIds);
  const extras = [...ranks.entries()]
    .filter(([teamId]) => !topListed.has(teamId))
    .sort(([, a], [, b]) => a - b)
    .slice(0, extraTopCount)
    .map(([teamId]) => teamId);
  return new Set([...topListed, ...extras]);
};

const compareHeadlineCandidates = (a: RankedFixture, b: RankedFixture): number =>
  a.positionSum - b.positionSum ||
  a.bestPosition - b.bestPosition ||
  a.kickoffAt.getTime() - b.kickoffAt.getTime() ||
  a.matchId - b.matchId;

/**
 * The main matches of one Premier League matchday (features/football.md): every match of a
 * favourite team with reason `favourite_team`, then at most one headline (`round_headline`)
 * chosen from the other fixtures. The headline comes from the fixtures between two big-set teams
 * (top-listed teams plus the `extraTopCount` highest-placed others) when there is one, otherwise
 * from all of them, and is the one with the lowest sum of table positions; ties go to the better
 * single position, then the earlier kickoff, then the lower match id.
 *
 * @throws RangeError when `extraTopCount` is not a whole number ≥ 0.
 */
export const selectMainMatches = (query: MainMatchesQuery): MainMatch[] => {
  const { fixtures, extraTopCount } = query;
  if (!Number.isInteger(extraTopCount) || extraTopCount < 0) {
    throw new RangeError(`extraTopCount must be a whole number ≥ 0: ${String(extraTopCount)}`);
  }
  const favourites = new Set(query.favouriteTeamIds);
  const isFavouriteMatch = ({ homeTeamId, awayTeamId }: MatchdayFixture): boolean =>
    favourites.has(homeTeamId) || favourites.has(awayTeamId);

  const ranks = rankTeams(query.standings, fixtures);
  const bigSet = buildBigSet(ranks, query.topListedTeamIds, extraTopCount);
  const candidates = fixtures
    .filter((fixture) => !isFavouriteMatch(fixture))
    .map((fixture): RankedFixture => {
      const home = positionOf(ranks, fixture.homeTeamId);
      const away = positionOf(ranks, fixture.awayTeamId);
      return { ...fixture, positionSum: home + away, bestPosition: Math.min(home, away) };
    });
  const tier1 = candidates.filter(
    ({ homeTeamId, awayTeamId }) => bigSet.has(homeTeamId) && bigSet.has(awayTeamId),
  );
  const pool = tier1.length > 0 ? tier1 : candidates;
  const [headline] = [...pool].sort(compareHeadlineCandidates);

  const favouriteMatches = fixtures
    .filter(isFavouriteMatch)
    .map(({ matchId }): MainMatch => ({ matchId, reason: 'favourite_team' }));
  return headline === undefined
    ? favouriteMatches
    : [...favouriteMatches, { matchId: headline.matchId, reason: 'round_headline' }];
};
