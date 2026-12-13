import { describe, expect, it } from 'vitest';
import {
  composeBrief,
  isBriefEmpty,
  type Brief,
  type BriefDeadline,
  type BriefEventCandidate,
  type BriefForecast,
  type BriefLocation,
  type ComposeBriefQuery,
} from './compose.ts';

/** Sunday 07:00 in Bratislava (UTC+1). */
const morning = new Date('2026-12-13T06:00:00Z');

const compose = (overrides: Partial<ComposeBriefQuery> = {}): Brief =>
  composeBrief({
    generatedAt: morning,
    now: overrides.generatedAt ?? morning,
    zone: 'Europe/Bratislava',
    locations: [],
    deadlines: [],
    events: [],
    outdatedSports: [],
    spoiler: { enabled: { football: true, f1: true }, autoRevealHours: 24 },
    ...overrides,
  });

const forecast: BriefForecast = {
  fetchedAt: new Date('2026-12-13T05:45:00Z'),
  temperature: 2.4,
  weatherCode: 3,
  minTemperature: -1.2,
  maxTemperature: 5.8,
  precipitationProbability: 40,
};

const location = (name: string, overrides: Partial<BriefLocation> = {}): BriefLocation => ({
  name,
  isPrimary: false,
  showInBrief: false,
  sortOrder: 0,
  forecast,
  ...overrides,
});

const deadline = (
  id: string,
  dueAt: string,
  priority: BriefDeadline['priority'] = 'medium',
): BriefDeadline => ({
  id,
  title: `Task ${id}`,
  subjectCode: null,
  dueAt: new Date(dueAt),
  priority,
});

type FootballCandidate = Extract<BriefEventCandidate, { kind: 'football_match' }>;
type F1Candidate = Extract<BriefEventCandidate, { kind: 'f1_session' }>;

const match = (overrides: Partial<FootballCandidate> = {}): FootballCandidate => ({
  kind: 'football_match',
  id: 'match',
  startsAt: new Date('2026-12-13T17:30:00Z'),
  homeTeam: 'Liverpool',
  awayTeam: 'Arsenal',
  competition: 'Premier League',
  isHeadline: false,
  isFollowed: true,
  status: 'scheduled',
  finishedAt: null,
  watchedAt: null,
  score: null,
  ...overrides,
});

const session = (overrides: Partial<F1Candidate> = {}): F1Candidate => ({
  kind: 'f1_session',
  id: 'session',
  startsAt: new Date('2026-12-13T13:00:00Z'),
  weekend: 'Abu Dhabi Grand Prix',
  sessionType: 'race',
  isFollowed: true,
  status: 'scheduled',
  finishedAt: null,
  watchedAt: null,
  classification: [],
  ...overrides,
});

const finishedMatch = (overrides: Partial<FootballCandidate> = {}): FootballCandidate =>
  match({
    startsAt: new Date('2026-12-12T17:30:00Z'),
    status: 'finished',
    finishedAt: new Date('2026-12-12T19:25:00Z'),
    score: { home: 7, away: 5, duration: 'REGULAR' },
    ...overrides,
  });

const finishedSession = (overrides: Partial<F1Candidate> = {}): F1Candidate =>
  session({
    startsAt: new Date('2026-12-12T13:00:00Z'),
    status: 'finished',
    finishedAt: new Date('2026-12-12T14:10:00Z'),
    classification: [
      { position: null, driver: 'Driver DNF' },
      { position: 4, driver: 'Driver D' },
      { position: 2, driver: 'Driver B' },
      { position: 1, driver: 'Driver A' },
      { position: 3, driver: 'Driver C' },
    ],
    ...overrides,
  });

const ids = (items: readonly { id: string }[] | undefined): string[] =>
  (items ?? []).map(({ id }) => id);

describe('sections', () => {
  it('omits every section when there is nothing to tell', () => {
    const brief = compose();

    expect(brief).toStrictEqual({
      localDate: '2026-12-13',
      weather: null,
      deadlines: null,
      todaySport: null,
      yesterdayResults: null,
    });
    expect(isBriefEmpty(brief)).toBe(true);
  });

  it.each<[string, Partial<ComposeBriefQuery>, keyof Brief]>([
    ['weather', { locations: [location('Home', { isPrimary: true })] }, 'weather'],
    ['deadlines', { deadlines: [deadline('a', '2026-12-13T22:59:00Z')] }, 'deadlines'],
    ["today's sport", { events: [match()] }, 'todaySport'],
    ["yesterday's results", { events: [finishedMatch()] }, 'yesterdayResults'],
  ])('has only the %s section when nothing else is known', (_name, query, section) => {
    const { localDate, ...sections } = compose(query);

    expect(localDate).toBe('2026-12-13');
    expect(
      Object.entries(sections)
        .filter(([, content]) => content !== null)
        .map(([name]) => name),
    ).toStrictEqual([section]);
    expect(isBriefEmpty({ localDate, ...sections })).toBe(false);
  });

  it('is empty when the weather is unavailable and nothing else is known', () => {
    const brief = compose({ locations: [location('Home', { isPrimary: true, forecast: null })] });

    expect(brief.weather).toStrictEqual({ kind: 'unavailable' });
    expect(isBriefEmpty(brief)).toBe(true);
  });

  it.each([
    ['just before local midnight', '2026-12-13T22:59:59Z', '2026-12-13'],
    ['at local midnight', '2026-12-13T23:00:00Z', '2026-12-14'],
    ['on the day the clocks go forward', '2026-03-29T05:00:00Z', '2026-03-29'],
  ])('belongs to the local day of its generation (%s)', (_case, generatedAt, localDate) => {
    expect(compose({ generatedAt: new Date(generatedAt) }).localDate).toBe(localDate);
  });
});

describe('weather', () => {
  const namesOf = ({ weather }: Brief): string[] =>
    weather?.kind === 'available' ? weather.locations.map(({ name }) => name) : [];

  it('shows the primary location first, then those with "show in brief" in their order', () => {
    const brief = compose({
      locations: [
        location('Third', { showInBrief: true, sortOrder: 3 }),
        location('Not shown', { sortOrder: 0 }),
        location('First', { showInBrief: true, sortOrder: 1 }),
        location('Primary', { isPrimary: true, sortOrder: 2 }),
      ],
    });

    expect(namesOf(brief)).toStrictEqual(['Primary', 'First', 'Third']);
  });

  it('is omitted when no location is primary or shown in the brief', () => {
    expect(compose({ locations: [location('Not shown')] }).weather).toBeNull();
  });

  it.each([
    ['exactly 6 hours old', '2026-12-13T00:00:00Z', 'available'],
    ['older than 6 hours', '2026-12-12T23:59:59Z', 'unavailable'],
  ])('reports a forecast %s as %s', (_case, fetchedAt, kind) => {
    const old = { ...forecast, fetchedAt: new Date(fetchedAt) };
    const brief = compose({ locations: [location('Home', { isPrimary: true, forecast: old })] });

    expect(brief.weather?.kind).toBe(kind);
  });

  it('keeps a location without a forecast next to one that has it', () => {
    const brief = compose({
      locations: [
        location('Home', { isPrimary: true }),
        location('New', { showInBrief: true, sortOrder: 1, forecast: null }),
      ],
    });

    expect(brief.weather).toStrictEqual({
      kind: 'available',
      locations: [
        { name: 'Home', isPrimary: true, forecast },
        { name: 'New', isPrimary: false, forecast: null },
      ],
    });
  });

  it('judges the forecast by the generation time when a stored brief is composed again', () => {
    const brief = compose({
      locations: [location('Home', { isPrimary: true })],
      now: new Date('2026-12-20T06:00:00Z'),
    });

    expect(brief.weather?.kind).toBe('available');
  });
});

describe('deadlines', () => {
  it.each([
    ['a minute before the brief', '2026-12-13T05:59:00Z', 'overdue'],
    ['at the time of the brief', '2026-12-13T06:00:00Z', 'dueToday'],
    ['at the end of the day', '2026-12-13T22:59:00Z', 'dueToday'],
    ['at local midnight', '2026-12-13T23:00:00Z', 'upcoming'],
    ['on the seventh day', '2026-12-20T22:59:00Z', 'upcoming'],
  ] as const)('puts a deadline due %s into %s', (_case, dueAt, group) => {
    const { deadlines } = compose({ deadlines: [deadline('a', dueAt)] });

    expect({
      dueToday: ids(deadlines?.dueToday),
      overdue: ids(deadlines?.overdue),
      upcoming: ids(deadlines?.upcoming),
    }).toStrictEqual({ dueToday: [], overdue: [], upcoming: [], [group]: ['a'] });
  });

  it('leaves out deadlines after the seventh day', () => {
    expect(compose({ deadlines: [deadline('a', '2026-12-20T23:00:00Z')] }).deadlines).toBeNull();
  });

  it('counts calendar days across a clock change', () => {
    const brief = compose({
      generatedAt: new Date('2026-03-28T06:00:00Z'),
      deadlines: [
        deadline('last', '2026-04-04T21:59:00Z'),
        deadline('too late', '2026-04-04T22:00:00Z'),
      ],
    });

    expect(ids(brief.deadlines?.upcoming)).toStrictEqual(['last']);
  });

  it('sorts by due time, then by priority', () => {
    const { deadlines } = compose({
      deadlines: [
        deadline('late', '2026-12-13T22:59:00Z', 'high'),
        deadline('low', '2026-12-13T12:00:00Z', 'low'),
        deadline('high', '2026-12-13T12:00:00Z', 'high'),
        deadline('medium', '2026-12-13T12:00:00Z', 'medium'),
      ],
    });

    expect(ids(deadlines?.dueToday)).toStrictEqual(['high', 'medium', 'low', 'late']);
  });

  it('lists five upcoming deadlines and counts the rest', () => {
    const upcoming = ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map((id, index) =>
      deadline(id, `2026-12-${String(20 - index)}T12:00:00Z`),
    );
    const { deadlines } = compose({ deadlines: upcoming });

    expect(ids(deadlines?.upcoming)).toStrictEqual(['a', 'b', 'c', 'd', 'e']);
    expect(deadlines?.moreUpcoming).toBe(2);
  });

  it('keeps every overdue deadline', () => {
    const overdue = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) =>
      deadline(id, '2026-12-01T12:00:00Z'),
    );

    expect(compose({ deadlines: overdue }).deadlines?.overdue).toHaveLength(6);
  });
});

describe("today's sport", () => {
  it('lists the followed events of the local day by start time, without results', () => {
    const { todaySport } = compose({
      events: [
        match({ id: 'evening', isHeadline: true }),
        session({ id: 'afternoon' }),
        match({ id: 'other', isFollowed: false }),
        match({ id: 'midnight', startsAt: new Date('2026-12-12T23:00:00Z') }),
        match({ id: 'tomorrow', startsAt: new Date('2026-12-13T23:00:00Z') }),
      ],
    });

    expect(ids(todaySport?.events)).toStrictEqual(['midnight', 'afternoon', 'evening']);
    expect(todaySport?.events.at(-1)).toStrictEqual({
      kind: 'football_match',
      id: 'evening',
      startsAt: new Date('2026-12-13T17:30:00Z'),
      homeTeam: 'Liverpool',
      awayTeam: 'Arsenal',
      competition: 'Premier League',
      isHeadline: true,
    });
  });

  it.each(['postponed', 'cancelled'] as const)('leaves out a %s event', (status) => {
    expect(compose({ events: [match({ status })] }).todaySport).toBeNull();
  });

  it.each([
    ['its source is failing', [match()], true],
    ['only the source of another sport is failing', [session()], false],
  ])('sets the "may be outdated" marker when %s', (_case, events, mayBeOutdated) => {
    const brief = compose({ events, outdatedSports: ['football'] });

    expect(brief.todaySport?.mayBeOutdated).toBe(mayBeOutdated);
  });

  it('holds no result of an event that has already finished today', () => {
    const brief = compose({
      events: [finishedMatch({ startsAt: new Date('2026-12-13T01:00:00Z') })],
    });

    expect(brief.todaySport?.events[0]).not.toHaveProperty('score');
    expect(brief.yesterdayResults).toBeNull();
  });
});

describe("yesterday's results", () => {
  const matchFacts = {
    kind: 'football_match',
    id: 'match',
    startsAt: new Date('2026-12-12T17:30:00Z'),
    homeTeam: 'Liverpool',
    awayTeam: 'Arsenal',
    competition: 'Premier League',
    isHeadline: false,
  };

  it('holds nothing of a result the spoiler rule hides', () => {
    const brief = compose({ events: [finishedMatch(), finishedSession()] });

    expect(brief.yesterdayResults?.map(({ kind }) => kind)).toStrictEqual(['hidden', 'hidden']);
    expect(brief.yesterdayResults?.[1]).toStrictEqual({
      kind: 'hidden',
      event: matchFacts,
      revealsAt: new Date('2026-12-13T19:25:00Z'),
    });
    expect(JSON.stringify(brief)).not.toMatch(/score|classification|Driver/);
  });

  it.each<[string, Partial<FootballCandidate>, Partial<ComposeBriefQuery>]>([
    ['the match is watched', { watchedAt: new Date('2026-12-12T21:00:00Z') }, {}],
    [
      'spoiler mode is off for football',
      {},
      { spoiler: { enabled: { football: false, f1: true }, autoRevealHours: 24 } },
    ],
    ['the stored brief is read after the reveal', {}, { now: new Date('2026-12-13T19:25:00Z') }],
  ])('shows the score when %s', (_case, overrides, query) => {
    const brief = compose({ events: [finishedMatch(overrides)], ...query });

    expect(brief.yesterdayResults).toStrictEqual([
      { kind: 'score', event: matchFacts, score: { home: 7, away: 5, duration: 'REGULAR' } },
    ]);
  });

  it('names the first three drivers of a visible F1 session', () => {
    const brief = compose({ events: [finishedSession({ watchedAt: morning })] });

    expect(brief.yesterdayResults?.[0]).toMatchObject({
      kind: 'podium',
      drivers: ['Driver A', 'Driver B', 'Driver C'],
    });
  });

  it('says that a visible result is missing until the provider delivers it', () => {
    const brief = compose({
      events: [
        finishedMatch({ watchedAt: morning, score: null }),
        finishedSession({
          watchedAt: morning,
          classification: [{ position: null, driver: 'Driver DNF' }],
        }),
      ],
    });

    expect(brief.yesterdayResults?.map(({ kind }) => kind)).toStrictEqual(['missing', 'missing']);
  });

  it.each<[string, Partial<FootballCandidate>]>([
    ['not finished', { status: 'live', finishedAt: null }],
    ['not followed', { isFollowed: false }],
    ['from the day before yesterday', { startsAt: new Date('2026-12-11T22:59:00Z') }],
  ])('leaves out a match that is %s', (_case, overrides) => {
    expect(compose({ events: [finishedMatch(overrides)] }).yesterdayResults).toBeNull();
  });
});
