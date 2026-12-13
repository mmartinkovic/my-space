import { describe, expect, it } from 'vitest';
import { resolveResultVisibility } from '../../spoiler/spoiler.ts';
import {
  renderSportsNotification,
  type F1ResultRow,
  type F1SessionType,
  type FinishedResultVisibility,
  type FootballScore,
  type RenderSportsNotificationQuery,
  type SportsNotification,
} from './sports.ts';

const fixture = { homeTeam: 'Liverpool', awayTeam: 'Arsenal', competition: 'Premier League' };
const qualifying = { weekend: 'Monaco Grand Prix', type: 'qualifying' } as const;

const visible: FinishedResultVisibility = { kind: 'visible' };
const hidden: FinishedResultVisibility = {
  kind: 'hidden',
  revealsAt: new Date('2026-12-14T19:25:00Z'),
};

const render = (
  notification: SportsNotification,
  overrides: Partial<Omit<RenderSportsNotificationQuery, 'notification'>> = {},
) =>
  renderSportsNotification({
    notification,
    locale: 'sk',
    zone: 'Europe/Bratislava',
    now: new Date('2026-12-13T16:30:00Z'),
    ...overrides,
  });

const footballResult = (
  visibility: FinishedResultVisibility,
  score: FootballScore | null = { home: 7, away: 5, duration: 'REGULAR' },
): SportsNotification => ({ type: 'football_result', fixture, visibility, score });

/** Twelve drivers in reverse order plus one that was not classified. */
const classification: readonly F1ResultRow[] = [
  { position: null, driver: 'Driver DNF' },
  ...Array.from({ length: 12 }, (_, index) => ({
    position: 12 - index,
    driver: `Driver ${String.fromCharCode(76 - index)}`,
  })),
];

const f1Result = (
  visibility: FinishedResultVisibility,
  rows: readonly F1ResultRow[] = classification,
): SportsNotification => ({
  type: 'f1_result',
  session: qualifying,
  visibility,
  classification: rows,
});

describe('football kickoff', () => {
  const kickoff: SportsNotification = {
    type: 'football_kickoff',
    fixture,
    startsAt: new Date('2026-12-13T17:30:00Z'),
  };

  it.each([
    ['sk', 'Výkop: 18:30 · Premier League'],
    ['en', 'Kick-off: 18:30 · Premier League'],
  ] as const)('gives both channels the teams and the local kickoff time (%s)', (locale, body) => {
    const content = { title: 'Liverpool – Arsenal', body };

    expect(render(kickoff, { locale })).toStrictEqual({
      webPush: content,
      telegram: { ...content, watchButton: null },
    });
  });

  it.each([
    ['the day before', '2026-12-12T17:30:00Z', 'Výkop: 13. 12. 2026, 18:30 · Premier League'],
    [
      'late the evening before',
      '2026-12-12T22:59:00Z',
      'Výkop: 13. 12. 2026, 18:30 · Premier League',
    ],
    ['just after local midnight', '2026-12-12T23:00:00Z', 'Výkop: 18:30 · Premier League'],
  ])('adds the date only when the match is not on the local day (%s)', (_case, now, body) => {
    expect(render(kickoff, { now: new Date(now) }).webPush.body).toBe(body);
  });

  it('shows the time in the given zone', () => {
    expect(render(kickoff, { zone: 'Europe/London' }).webPush.body).toContain('17:30');
  });
});

describe('F1 session start', () => {
  it.each<[F1SessionType, string, string]>([
    ['fp1', '1. tréning', 'Practice 1'],
    ['fp2', '2. tréning', 'Practice 2'],
    ['fp3', '3. tréning', 'Practice 3'],
    ['sprint_qualifying', 'Kvalifikácia na šprint', 'Sprint Qualifying'],
    ['sprint', 'Šprint', 'Sprint'],
    ['qualifying', 'Kvalifikácia', 'Qualifying'],
    ['race', 'Preteky', 'Race'],
  ])('names the weekend and the session %s', (type, slovak, english) => {
    const start: SportsNotification = {
      type: 'f1_session_start',
      session: { weekend: 'Monaco Grand Prix', type },
      startsAt: new Date('2026-12-13T17:00:00Z'),
    };

    expect(render(start)).toStrictEqual({
      webPush: { title: `Monaco Grand Prix · ${slovak}`, body: 'Začiatok: 18:00' },
      telegram: {
        title: `Monaco Grand Prix · ${slovak}`,
        body: 'Začiatok: 18:00',
        watchButton: null,
      },
    });
    expect(render(start, { locale: 'en' }).webPush).toStrictEqual({
      title: `Monaco Grand Prix · ${english}`,
      body: 'Start: 18:00',
    });
  });
});

describe('football result', () => {
  it.each([
    ['sk', 'Liverpool – Arsenal skončil', '👀 Pozreté'],
    ['en', 'Liverpool – Arsenal has finished', '👀 Watched'],
  ] as const)(
    'says only that a hidden match is over and offers the Watched button (%s)',
    (locale, body, watchButton) => {
      const rendered = render(footballResult(hidden), { locale });

      expect(rendered).toStrictEqual({
        webPush: { title: 'Premier League', body },
        telegram: { title: 'Premier League', body, watchButton },
      });
      expect(JSON.stringify(rendered)).not.toMatch(/\d/);
    },
  );

  it('gives away neither extra time nor penalties of a hidden match', () => {
    const regular = render(footballResult(hidden));

    expect(
      render(footballResult(hidden, { home: 7, away: 5, duration: 'PENALTY_SHOOTOUT' })),
    ).toStrictEqual(regular);
    expect(
      render(footballResult(hidden, { home: 7, away: 5, duration: 'EXTRA_TIME' })),
    ).toStrictEqual(regular);
    expect(render(footballResult(hidden, null))).toStrictEqual(regular);
  });

  it.each([
    ['sk', 'REGULAR', 'Liverpool – Arsenal 7:5'],
    ['sk', 'EXTRA_TIME', 'Liverpool – Arsenal 7:5 (po predĺžení)'],
    ['sk', 'PENALTY_SHOOTOUT', 'Liverpool – Arsenal 7:5 (p. pk.)'],
    ['en', 'REGULAR', 'Liverpool 7–5 Arsenal'],
    ['en', 'EXTRA_TIME', 'Liverpool 7–5 Arsenal (after extra time)'],
    ['en', 'PENALTY_SHOOTOUT', 'Liverpool 7–5 Arsenal (after penalties)'],
  ] as const)('shows the score of a visible match (%s, %s)', (locale, duration, body) => {
    const score = { home: 7, away: 5, duration };

    expect(render(footballResult(visible, score), { locale })).toStrictEqual({
      webPush: { title: 'Premier League', body },
      telegram: { title: 'Premier League', body, watchButton: null },
    });
  });

  it('keeps a goalless score', () => {
    const score: FootballScore = { home: 0, away: 0, duration: 'REGULAR' };

    expect(render(footballResult(visible, score)).webPush.body).toBe('Liverpool – Arsenal 0:0');
  });

  it('falls back to the finished text while a visible match has no score', () => {
    expect(render(footballResult(visible, null)).telegram).toStrictEqual({
      title: 'Premier League',
      body: 'Liverpool – Arsenal skončil',
      watchButton: null,
    });
  });
});

describe('result with the spoiler rule', () => {
  it.each([
    ['on', null, 'Liverpool – Arsenal skončil'],
    ['off', null, 'Liverpool – Arsenal 7:5'],
    ['on but the match is watched', new Date('2026-12-13T20:00:00Z'), 'Liverpool – Arsenal 7:5'],
  ])('renders a followed match with spoiler mode %s', (mode, watchedAt, body) => {
    const visibility = resolveResultVisibility({
      event: { isFollowed: true, finishedAt: new Date('2026-12-13T19:25:00Z') },
      spoilerEnabledForSport: mode !== 'off',
      watchedAt,
      now: new Date('2026-12-13T20:00:00Z'),
      autoRevealHours: 24,
    });
    if (visibility.kind === 'not-finished') {
      throw new Error('The match is finished');
    }

    const rendered = render(footballResult(visibility));

    expect(rendered.webPush.body).toBe(body);
    expect(rendered.telegram.body).toBe(body);
  });
});

describe('F1 result', () => {
  it.each([
    ['sk', 'Monaco Grand Prix · Kvalifikácia', 'Výsledky sú k dispozícii', '👀 Pozreté'],
    ['en', 'Monaco Grand Prix · Qualifying', 'Results are available', '👀 Watched'],
  ] as const)(
    'names no driver of a hidden session and offers the Watched button (%s)',
    (locale, title, body, watchButton) => {
      const rendered = render(f1Result(hidden), { locale });

      expect(rendered).toStrictEqual({
        webPush: { title, body },
        telegram: { title, body, watchButton },
      });
      expect(JSON.stringify(rendered)).not.toContain('Driver');
    },
  );

  it('lists the podium in the push and the top ten in Telegram, in finishing order', () => {
    const rendered = render(f1Result(visible));

    expect(rendered.webPush.body).toBe('1. Driver A, 2. Driver B, 3. Driver C');
    expect(rendered.telegram.watchButton).toBeNull();
    expect(rendered.telegram.body.split('\n')).toStrictEqual(
      Array.from('ABCDEFGHIJ', (letter, index) => `${String(index + 1)}. Driver ${letter}`),
    );
  });

  it.each([
    ['is empty', []],
    ['has no classified driver', [{ position: null, driver: 'Driver DNF' }]],
  ])('only announces the results when the visible classification %s', (_case, rows) => {
    const content = {
      title: 'Monaco Grand Prix · Kvalifikácia',
      body: 'Výsledky sú k dispozícii',
    };

    expect(render(f1Result(visible, rows))).toStrictEqual({
      webPush: content,
      telegram: { ...content, watchButton: null },
    });
  });
});
