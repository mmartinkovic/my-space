import { asc, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { competition, footballMatch, sportEvent, team } from './sports.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

type NewTeam = typeof team.$inferInsert;
type NewSportEvent = typeof sportEvent.$inferInsert;
type NewFootballMatch = typeof footballMatch.$inferInsert;

let externalIdCounter = 0;
/** A distinct provider id per insert, so only the constraint under test can fail. */
const uniqueExternalId = () => {
  externalIdCounter += 1;
  return String(100_000 + externalIdCounter);
};

const HOUR_MS = 60 * 60 * 1000;
const KICKOFF = new Date('2026-12-12T15:00:00Z');

const [premierLeague] = await db.select().from(competition).where(eq(competition.code, 'PL'));
if (premierLeague === undefined) throw new Error('The PL competition is not seeded');

const insertTeam = async (overrides: Partial<NewTeam> = {}) => {
  const [row] = await db
    .insert(team)
    .values({
      provider: 'football_data',
      externalId: uniqueExternalId(),
      name: 'Test Football Club',
      shortName: 'Test FC',
      tla: 'TFC',
      ...overrides,
    })
    .returning();
  if (row === undefined) throw new Error('Insert returned no team');
  return row;
};

const newSportEvent = (overrides: Partial<NewSportEvent> = {}): NewSportEvent => ({
  kind: 'football_match',
  sport: 'football',
  competitionId: premierLeague.id,
  provider: 'football_data',
  externalId: uniqueExternalId(),
  startsAt: KICKOFF,
  endsAt: new Date(KICKOFF.getTime() + 2 * HOUR_MS),
  status: 'scheduled',
  isFollowed: false,
  ...overrides,
});

const insertSportEvent = async (overrides: Partial<NewSportEvent> = {}) => {
  const [row] = await db.insert(sportEvent).values(newSportEvent(overrides)).returning();
  if (row === undefined) throw new Error('Insert returned no sport event');
  return row;
};

const home = await insertTeam({ name: 'Home Club', tla: 'HOM' });
const away = await insertTeam({ name: 'Away Club', tla: 'AWY' });

/** A match row for a fresh event, so the primary key never collides. */
const newFootballMatch = async (
  overrides: Partial<NewFootballMatch> = {},
): Promise<NewFootballMatch> => {
  const { id } = await insertSportEvent();
  return {
    eventId: id,
    homeTeamId: home.id,
    awayTeamId: away.id,
    season: 2026,
    matchday: 16,
    stage: 'REGULAR_SEASON',
    isBigMatch: false,
    ...overrides,
  };
};

describe('competition', () => {
  it('is seeded with the football competitions in scope', async () => {
    const rows = await db
      .select({
        sport: competition.sport,
        provider: competition.provider,
        externalId: competition.externalId,
        code: competition.code,
        followed: competition.followed,
      })
      .from(competition)
      .orderBy(asc(competition.code));

    expect(rows).toEqual([
      {
        sport: 'football',
        provider: 'football_data',
        externalId: '2001',
        code: 'CL',
        followed: true,
      },
      {
        sport: 'football',
        provider: 'football_data',
        externalId: '2014',
        code: 'PD',
        followed: true,
      },
      {
        sport: 'football',
        provider: 'football_data',
        externalId: '2021',
        code: 'PL',
        followed: true,
      },
    ]);
  });

  it.each<[string, { externalId: string; code: string }, string]>([
    [
      'a second row with the same provider id',
      { externalId: '2021', code: 'XX' },
      'provider_external_id_unique',
    ],
    ['a second row with the same code', { externalId: '9999', code: 'PL' }, 'code_unique'],
  ])('rejects %s', async (_case, values, constraint) => {
    await expectViolation(
      db.insert(competition).values({
        sport: 'football',
        provider: 'football_data',
        name: 'Duplicate',
        followed: false,
        ...values,
      }),
      `competition_${constraint}`,
    );
  });
});

describe('team', () => {
  it('is neither favourite nor top listed by default', async () => {
    const row = await insertTeam();

    expect(row).toMatchObject({ isFavourite: false, isTopListed: false });
  });

  it('keeps one team per provider id', async () => {
    const externalId = uniqueExternalId();
    await insertTeam({ externalId });

    await expectViolation(insertTeam({ externalId }), 'team_provider_external_id_unique');
  });

  it('returns a two-letter code without padding', async () => {
    const row = await insertTeam({ tla: 'FK' });

    expect(row.tla).toBe('FK');
  });

  it('accepts the same id from another provider', async () => {
    const externalId = uniqueExternalId();
    await insertTeam({ externalId });

    const row = await insertTeam({ externalId, provider: 'other_provider' });

    expect(row.externalId).toBe(externalId);
  });
});

describe('sport_event', () => {
  it('stores a scheduled match without a finish time', async () => {
    const values = newSportEvent();
    const row = await insertSportEvent(values);

    expect(row).toMatchObject({ ...values, finishedAt: null, isStartTimeKnown: true });
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('keeps one event per provider id', async () => {
    const externalId = uniqueExternalId();
    await insertSportEvent({ externalId });

    await expectViolation(
      db.insert(sportEvent).values(newSportEvent({ externalId })),
      'sport_event_provider_external_id_unique',
    );
  });

  it.each<[string, Partial<NewSportEvent>, string]>([
    ['a football match of another sport', { sport: 'f1' }, 'kind_check'],
    ['an F1 session of the football sport', { kind: 'f1_session' }, 'kind_check'],
    ['an end before the start', { endsAt: new Date(KICKOFF.getTime() - HOUR_MS) }, 'ends_at_check'],
    ['an end equal to the start', { endsAt: KICKOFF }, 'ends_at_check'],
    ['a finished event without finished_at', { status: 'finished' }, 'finished_at_check'],
    ['finished_at on a live event', { status: 'live', finishedAt: KICKOFF }, 'finished_at_check'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    await expectViolation(
      db.insert(sportEvent).values(newSportEvent(overrides)),
      `sport_event_${constraint}`,
    );
  });

  it('accepts an F1 session and a finished event', async () => {
    const finishedAt = new Date(KICKOFF.getTime() + 2 * HOUR_MS);
    const values = newSportEvent({
      kind: 'f1_session',
      sport: 'f1',
      status: 'finished',
      finishedAt,
    });
    const row = await insertSportEvent(values);

    expect(row).toMatchObject(values);
  });

  it('keeps a competition that still has events', async () => {
    const [cup] = await db
      .insert(competition)
      .values({
        sport: 'football',
        provider: 'football_data',
        externalId: uniqueExternalId(),
        code: 'TST',
        name: 'Test Cup',
        followed: false,
      })
      .returning();
    if (cup === undefined) throw new Error('Insert returned no competition');
    await insertSportEvent({ competitionId: cup.id });

    await expectViolation(
      db.delete(competition).where(eq(competition.id, cup.id)),
      'sport_event_competition_id_competition_id_fk',
    );
  });
});

describe('football_match', () => {
  it('stores a match without a score or big-match flag', async () => {
    const values = await newFootballMatch();
    const [row] = await db.insert(footballMatch).values(values).returning();

    expect(row).toMatchObject({
      ...values,
      homeScore: null,
      awayScore: null,
      scoreDuration: null,
      bigMatchReason: null,
    });
  });

  it.each<[string, Partial<NewFootballMatch>, string]>([
    ['a team playing itself', { awayTeamId: home.id }, 'teams_check'],
    ['only a home score', { homeScore: 1 }, 'score_check'],
    ['only an away score', { awayScore: 0 }, 'score_check'],
    ['a negative score', { homeScore: -1, awayScore: 0 }, 'score_check'],
    ['an unknown score duration', { scoreDuration: 'GOLDEN_GOAL' }, 'score_duration_check'],
    [
      'only home penalties',
      { homeScore: 1, awayScore: 1, scoreDuration: 'PENALTY_SHOOTOUT', homePenalties: 4 },
      'penalties_check',
    ],
    [
      'negative penalties',
      {
        homeScore: 1,
        awayScore: 1,
        scoreDuration: 'PENALTY_SHOOTOUT',
        homePenalties: 4,
        awayPenalties: -1,
      },
      'penalties_check',
    ],
    [
      'penalties without a shootout',
      {
        homeScore: 1,
        awayScore: 1,
        scoreDuration: 'EXTRA_TIME',
        homePenalties: 4,
        awayPenalties: 3,
      },
      'penalties_duration_check',
    ],
    [
      'penalties without a score',
      { homePenalties: 4, awayPenalties: 3 },
      'penalties_duration_check',
    ],
    ['a big match without a reason', { isBigMatch: true }, 'big_match_check'],
    ['a reason on an ordinary match', { bigMatchReason: 'favourite_team' }, 'big_match_check'],
    [
      'a round headline without a matchday',
      { isBigMatch: true, bigMatchReason: 'round_headline', matchday: null },
      'headline_matchday_check',
    ],
  ])('rejects %s', async (_case, overrides, constraint) => {
    await expectViolation(
      db.insert(footballMatch).values(await newFootballMatch(overrides)),
      `football_match_${constraint}`,
    );
  });

  it('accepts a finished knockout match won on penalties by a favourite team', async () => {
    const values = await newFootballMatch({
      matchday: null,
      stage: 'LAST_16',
      homeScore: 2,
      awayScore: 2,
      scoreDuration: 'PENALTY_SHOOTOUT',
      homePenalties: 4,
      awayPenalties: 3,
      isBigMatch: true,
      bigMatchReason: 'favourite_team',
    });
    const [row] = await db.insert(footballMatch).values(values).returning();

    expect(row).toMatchObject(values);
  });

  it('allows one round headline per matchday', async () => {
    const headline = { isBigMatch: true, bigMatchReason: 'round_headline', matchday: 20 } as const;
    await db.insert(footballMatch).values(await newFootballMatch(headline));
    await db.insert(footballMatch).values(await newFootballMatch({ ...headline, matchday: 21 }));
    await db.insert(footballMatch).values(
      await newFootballMatch({
        isBigMatch: true,
        bigMatchReason: 'favourite_team',
        matchday: 20,
      }),
    );

    await expectViolation(
      db.insert(footballMatch).values(await newFootballMatch(headline)),
      'football_match_round_headline_unique',
    );
  });

  it('is deleted with its event, and its teams cannot be deleted while it exists', async () => {
    const values = await newFootballMatch();
    await db.insert(footballMatch).values(values);

    await expectViolation(
      db.delete(team).where(eq(team.id, home.id)),
      'football_match_home_team_id_team_id_fk',
    );

    await db.delete(sportEvent).where(eq(sportEvent.id, values.eventId));
    const remaining = await db
      .select()
      .from(footballMatch)
      .where(eq(footballMatch.eventId, values.eventId));
    expect(remaining).toEqual([]);
  });
});
