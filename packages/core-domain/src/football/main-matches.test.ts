import { describe, expect, it } from 'vitest';
import { selectMainMatches } from './main-matches.ts';
import type { MainMatchesQuery, MatchdayFixture, StandingPosition } from './main-matches.ts';

// football-data.org team ids.
const ARS = 57;
const AVL = 58;
const CHE = 61;
const EVE = 62;
const FUL = 63;
const LIV = 64;
const MCI = 65;
const MUN = 66;
const NEW = 67;
const SUN = 71;
const TOT = 73;
const WOL = 76;
const BUR = 328;
const LEE = 341;
const NFO = 351;
const CRY = 354;
const BHA = 397;
const BRE = 402;
const WHU = 563;
const BOU = 1044;
const IPS = 349;
const LEI = 338;
const SOU = 340;

const table = (...teamIds: number[]): StandingPosition[] =>
  teamIds.map((teamId, index) => ({ teamId, position: index + 1 }));

// Positions: ARS 1, MCI 2, LIV 3, CHE 4, NEW 5, AVL 6, NFO 7, BHA 8, BOU 9, BRE 10, FUL 11,
// CRY 12, EVE 13, WHU 14, MUN 15, WOL 16, TOT 17, LEE 18, BUR 19, SUN 20.
const standings = table(
  ARS,
  MCI,
  LIV,
  CHE,
  NEW,
  AVL,
  NFO,
  BHA,
  BOU,
  BRE,
  FUL,
  CRY,
  EVE,
  WHU,
  MUN,
  WOL,
  TOT,
  LEE,
  BUR,
  SUN,
);

const kickoff = (hour: number): Date => new Date(Date.UTC(2026, 11, 12, hour));

const fixture = (
  matchId: number,
  homeTeamId: number,
  awayTeamId: number,
  kickoffAt: Date = kickoff(15),
): MatchdayFixture => ({ matchId, homeTeamId, awayTeamId, kickoffAt });

const baseQuery: MainMatchesQuery = {
  fixtures: [],
  favouriteTeamIds: [LIV],
  topListedTeamIds: [LIV, MUN, MCI, CHE, TOT, ARS],
  standings,
  extraTopCount: 4,
};

const select = (overrides: Partial<MainMatchesQuery>): Array<[number, string]> =>
  selectMainMatches({ ...baseQuery, ...overrides }).map(({ matchId, reason }) => [matchId, reason]);

describe('selectMainMatches', () => {
  it.each<[string, MatchdayFixture[], Array<[number, string]>]>([
    [
      'Liverpool at home against a bottom team',
      [fixture(1, LIV, SUN), fixture(2, ARS, MCI)],
      [
        [1, 'favourite_team'],
        [2, 'round_headline'],
      ],
    ],
    [
      'Liverpool away in the best pairing of the round',
      [fixture(1, MCI, LIV), fixture(2, CHE, NEW), fixture(3, ARS, SUN)],
      [
        [1, 'favourite_team'],
        [2, 'round_headline'],
      ],
    ],
  ])('marks the Liverpool match as favourite_team (%s)', (_case, fixtures, expected) => {
    expect(select({ fixtures })).toEqual(expected);
  });

  it('picks the tier-1 match with the lowest position sum', () => {
    const fixtures = [
      fixture(1, LIV, WOL),
      fixture(2, MUN, TOT), // 15 + 17 = 32
      fixture(3, CHE, AVL), // 4 + 6 = 10
      fixture(4, ARS, NEW), // 1 + 5 = 6
      fixture(5, MCI, BUR), // 2 + 19, BUR not in the big set
    ];
    expect(select({ fixtures })).toEqual([
      [1, 'favourite_team'],
      [4, 'round_headline'],
    ]);
  });

  it('prefers a tier-1 match over a better-placed pairing outside the big set', () => {
    const fixtures = [
      fixture(1, ARS, BOU), // 1 + 9 = 10, BOU is only the 5th-best other team
      fixture(2, MUN, TOT), // 15 + 17 = 32, both top-listed
    ];
    expect(select({ fixtures })).toEqual([[2, 'round_headline']]);
  });

  it('chooses the next best pairing when Liverpool would be in the best one', () => {
    const fixtures = [
      fixture(1, LIV, ARS), // 3 + 1 = 4
      fixture(2, MCI, CHE), // 2 + 4 = 6
      fixture(3, NEW, AVL), // 5 + 6 = 11
    ];
    expect(select({ fixtures })).toEqual([
      [1, 'favourite_team'],
      [2, 'round_headline'],
    ]);
  });

  it('falls back to all candidates when no match is between two big-set teams', () => {
    const fixtures = [
      fixture(1, LIV, CHE),
      fixture(2, ARS, BUR), // 1 + 19 = 20
      fixture(3, BOU, BRE), // 9 + 10 = 19
      fixture(4, MCI, SUN), // 2 + 20 = 22
    ];
    expect(select({ fixtures })).toEqual([
      [1, 'favourite_team'],
      [3, 'round_headline'],
    ]);
  });

  it.each<[number, MatchdayFixture[], number]>([
    // MUN v TOT: 15 + 17 = 32 (both top-listed); NEW v AVL: 5 + 6 = 11; NEW v NFO: 5 + 7 = 12.
    [0, [fixture(1, MUN, TOT), fixture(2, NEW, AVL)], 1],
    [2, [fixture(1, MUN, TOT), fixture(2, NEW, AVL)], 2],
    [2, [fixture(1, MUN, TOT), fixture(2, NEW, NFO)], 1],
    [3, [fixture(1, MUN, TOT), fixture(2, NEW, NFO)], 2],
  ])(
    'adds the %i highest-placed other teams to the big set',
    (extraTopCount, fixtures, headline) => {
      expect(select({ fixtures, extraTopCount })).toEqual([[headline, 'round_headline']]);
    },
  );

  describe('tie-breaks', () => {
    it('prefers the better single position on an equal position sum', () => {
      const fixtures = [
        fixture(1, MCI, BOU), // 2 + 9 = 11
        fixture(2, ARS, BRE), // 1 + 10 = 11
        fixture(3, AVL, NFO), // 6 + 7 = 13
      ];
      expect(select({ fixtures, extraTopCount: 10 })).toEqual([[2, 'round_headline']]);
    });

    // Unique table positions tie only for the same pairing, so these cases repeat one.
    it('prefers the earlier kickoff when the positions tie', () => {
      const fixtures = [fixture(1, ARS, TOT, kickoff(17)), fixture(2, TOT, ARS, kickoff(14))];
      expect(select({ fixtures })).toEqual([[2, 'round_headline']]);
    });

    it('prefers the lower match id when the kickoff ties too', () => {
      const fixtures = [fixture(9, ARS, TOT), fixture(8, TOT, ARS)];
      expect(select({ fixtures })).toEqual([[8, 'round_headline']]);
    });
  });

  describe('matchday 1', () => {
    // Previous season's final table; SOU, LEI and IPS were relegated, SUN, LEE and BUR promoted.
    const previousSeason = table(
      LIV,
      ARS,
      MCI,
      CHE,
      NEW,
      AVL,
      NFO,
      BHA,
      BOU,
      BRE,
      FUL,
      CRY,
      EVE,
      WHU,
      MUN,
      WOL,
      TOT,
      LEI,
      IPS,
      SOU,
    );

    it('ranks promoted teams below the previous table, ordered by team id', () => {
      const fixtures = [
        fixture(1, SUN, LEE), // 21 + 23 = 44 (by id: SUN 71, BUR 328, LEE 341)
        fixture(2, BUR, WOL), // 22 + 16 = 38
      ];
      expect(select({ fixtures, standings: previousSeason, topListedTeamIds: [] })).toEqual([
        [2, 'round_headline'],
      ]);
    });

    it('lets promoted teams join the big set only after every ranked team', () => {
      const fixtures = [fixture(1, LIV, BUR), fixture(2, ARS, SUN), fixture(3, CHE, MCI)];
      expect(select({ fixtures, standings: previousSeason, extraTopCount: 10 })).toEqual([
        [1, 'favourite_team'],
        [3, 'round_headline'],
      ]);
    });

    it('works without any table at all', () => {
      const fixtures = [fixture(1, SUN, LEE), fixture(2, BUR, WOL)];
      // Ranking by team id: SUN 71 (1), WOL 76 (2), BUR 328 (3), LEE 341 (4); both sums are 5.
      expect(select({ fixtures, standings: [], topListedTeamIds: [] })).toEqual([
        [1, 'round_headline'],
      ]);
    });
  });

  it('returns only the headline when Liverpool has no fixture in the round', () => {
    const fixtures = [fixture(1, ARS, MCI), fixture(2, CHE, TOT)];
    expect(select({ fixtures })).toEqual([[1, 'round_headline']]);
  });

  it('returns only the Liverpool match when no other fixture remains', () => {
    expect(select({ fixtures: [fixture(1, LIV, SUN)] })).toEqual([[1, 'favourite_team']]);
  });

  it('returns nothing for a matchday without fixtures', () => {
    expect(select({ fixtures: [] })).toEqual([]);
  });

  it.each([-1, 1.5, Number.NaN])('rejects extraTopCount %s', (extraTopCount) => {
    expect(() => selectMainMatches({ ...baseQuery, extraTopCount })).toThrow(RangeError);
  });
});
