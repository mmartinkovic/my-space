import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { mapMatches, mapTeams, type FootballFixture } from './mapper.ts';
import { matchesSchema, teamsSchema, type FootballDataMatch } from './schemas.ts';

const loadFixture = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));

const today = matchesSchema.parse(await loadFixture('matches-all-2026-12-20.json'));
const laLiga = matchesSchema.parse(await loadFixture('matches-pd-2026.json'));
const championsLeague = matchesSchema.parse(await loadFixture('matches-cl-2025.json'));

const fixtureById = (fixtures: readonly FootballFixture[], id: number): FootballFixture => {
  const fixture = fixtures.find(({ footballDataId }) => footballDataId === id);
  if (fixture === undefined) {
    throw new Error(`match ${String(id)} was not mapped`);
  }
  return fixture;
};

describe('mapMatches on recorded league matches', () => {
  it('maps a finished match', () => {
    expect(fixtureById(mapMatches(today), 560699)).toEqual({
      footballDataId: 560699,
      competition: 'PL',
      season: 2026,
      stage: 'REGULAR_SEASON',
      matchday: 16,
      kickoffAt: new Date('2026-12-20T16:30:00Z'),
      isKickoffTimeKnown: true,
      status: 'finished',
      homeTeam: { footballDataId: 57, name: 'Arsenal FC', shortName: 'Arsenal', tla: 'ARS' },
      awayTeam: {
        footballDataId: 66,
        name: 'Manchester United FC',
        shortName: 'Man United',
        tla: 'MUN',
      },
      score: { home: 3, away: 2, duration: 'REGULAR', penalties: null },
    });
  });

  it('maps a running match with its running score', () => {
    expect(fixtureById(mapMatches(today), 564789)).toMatchObject({
      competition: 'PD',
      status: 'live',
      score: { home: 1, away: 0 },
    });
  });

  it('maps a match with a fixed kickoff and no score', () => {
    expect(fixtureById(mapMatches(today), 564796)).toMatchObject({
      status: 'scheduled',
      kickoffAt: new Date('2026-12-20T20:00:00Z'),
      isKickoffTimeKnown: true,
      score: null,
    });
  });

  it('marks midnight of a match without a kickoff time as a placeholder', () => {
    const fixture = fixtureById(mapMatches(laLiga), 564818);

    expect(fixture).toMatchObject({ status: 'scheduled', isKickoffTimeKnown: false, score: null });
    expect(fixture.kickoffAt.toISOString()).toMatch(/T00:00:00\.000Z$/);
  });

  it('sorts by kickoff, then by id', () => {
    const fixtures = mapMatches({ matches: today.matches.toReversed() });

    expect(fixtures).toEqual(mapMatches(today));
    expect(fixtures).toHaveLength(9);
    const kickoffs = fixtures.map(({ kickoffAt }) => kickoffAt.getTime());
    expect(kickoffs).toEqual(kickoffs.toSorted((a, b) => a - b));
  });
});

describe('mapMatches on recorded Champions League matches', () => {
  const fixtures = mapMatches(championsLeague);

  it('keeps the round of the league phase and a code shorter than three letters', () => {
    expect(fixtureById(fixtures, 552020)).toMatchObject({
      season: 2025,
      stage: 'LEAGUE_STAGE',
      matchday: 2,
      homeTeam: { footballDataId: 5721, tla: 'FK' },
    });
  });

  it.each([
    { name: 'first leg', id: 552055, stage: 'PLAYOFFS' },
    { name: 'second leg', id: 552063, stage: 'PLAYOFFS' },
    { name: 'final', id: 552096, stage: 'FINAL' },
  ])('has no matchday for a knockout match ($name)', ({ id, stage }) => {
    expect(fixtureById(fixtures, id)).toMatchObject({ stage, matchday: null });
  });

  it('counts the goals of the extra time', () => {
    expect(fixtureById(fixtures, 552063).score).toEqual({
      home: 3,
      away: 2,
      duration: 'EXTRA_TIME',
      penalties: null,
    });
  });

  it('separates the shootout from the score', () => {
    expect(fixtureById(fixtures, 552096).score).toEqual({
      home: 1,
      away: 1,
      duration: 'PENALTY_SHOOTOUT',
      penalties: { home: 4, away: 3 },
    });
  });
});

describe('mapMatches', () => {
  const [match] = today.matches;
  if (match === undefined) {
    throw new Error('the recorded response has no match');
  }

  it.each<[FootballDataMatch['status'], FootballFixture['status']]>([
    ['SCHEDULED', 'scheduled'],
    ['TIMED', 'scheduled'],
    ['IN_PLAY', 'live'],
    ['PAUSED', 'live'],
    ['EXTRA_TIME', 'live'],
    ['PENALTY_SHOOTOUT', 'live'],
    ['SUSPENDED', 'live'],
    ['FINISHED', 'finished'],
    ['AWARDED', 'finished'],
    ['POSTPONED', 'postponed'],
    ['CANCELLED', 'cancelled'],
  ])('maps the status %s to %s', (status, expected) => {
    expect(mapMatches({ matches: [{ ...match, status }] })).toMatchObject([{ status: expected }]);
  });

  it('leaves out a match whose teams are not known yet', () => {
    expect(mapMatches({ matches: [{ ...match, awayTeam: null }, match] })).toHaveLength(1);
  });
});

describe('matchesSchema', () => {
  it('accepts a response without matches', async () => {
    expect(matchesSchema.parse(await loadFixture('matches-cl-none.json'))).toEqual({ matches: [] });
  });

  it('reads a side without an id as not known yet', async () => {
    const raw = await loadFixture('matches-cl-2025.json');
    const unknownSide = { id: null, name: null, shortName: null, tla: null, crest: null };
    const withUnknownSide: unknown = JSON.parse(JSON.stringify(raw), (key, value: unknown) =>
      key === 'awayTeam' ? unknownSide : value,
    );

    expect(matchesSchema.parse(withUnknownSide).matches.map(({ awayTeam }) => awayTeam)).toEqual(
      championsLeague.matches.map(() => null),
    );
  });
});

describe('mapTeams on the recorded Premier League teams', () => {
  it('maps every team', async () => {
    const teams = mapTeams(teamsSchema.parse(await loadFixture('teams-pl-2026.json')));

    expect(teams).toHaveLength(20);
    expect(teams).toContainEqual({
      footballDataId: 64,
      name: 'Liverpool FC',
      shortName: 'Liverpool',
      tla: 'LIV',
    });
    // The default top teams are found by their code (DATA-SOURCES.md §2).
    expect(teams.map(({ tla }) => tla)).toEqual(
      expect.arrayContaining(['LIV', 'MUN', 'MCI', 'CHE', 'TOT', 'ARS']),
    );
  });
});
