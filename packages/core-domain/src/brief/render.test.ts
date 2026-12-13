import { describe, expect, it } from 'vitest';
import {
  composeBrief,
  type Brief,
  type BriefDeadline,
  type BriefEvent,
  type BriefForecast,
  type BriefResult,
} from './compose.ts';
import { renderBrief } from './render.ts';

const zone = 'Europe/Bratislava';

const emptyBrief: Brief = {
  localDate: '2026-12-13',
  weather: null,
  deadlines: null,
  todaySport: null,
  yesterdayResults: null,
};

const render = (sections: Partial<Brief>, locale: 'sk' | 'en' = 'sk') =>
  renderBrief({ brief: { ...emptyBrief, ...sections }, locale, zone });

const forecast: BriefForecast = {
  fetchedAt: new Date('2026-12-13T05:45:00Z'),
  temperature: 2.4,
  weatherCode: 3,
  minTemperature: -0.4,
  maxTemperature: 5.8,
  precipitationProbability: 40,
};

const deadline = (
  title: string,
  dueAt: string,
  subjectCode: string | null = null,
): BriefDeadline => ({
  id: title,
  title,
  subjectCode,
  dueAt: new Date(dueAt),
  priority: 'medium',
});

const dueToday = (titles: readonly string[]): Pick<Brief, 'deadlines'> => ({
  deadlines: {
    dueToday: titles.map((title) => deadline(title, '2026-12-13T22:59:00Z')),
    overdue: [],
    upcoming: [],
    moreUpcoming: 0,
  },
});

const match: Extract<BriefEvent, { kind: 'football_match' }> = {
  kind: 'football_match',
  id: 'match-id',
  startsAt: new Date('2026-12-13T17:30:00Z'),
  homeTeam: 'Liverpool',
  awayTeam: 'Arsenal',
  competition: 'Premier League',
  isHeadline: false,
};

const race: Extract<BriefEvent, { kind: 'f1_session' }> = {
  kind: 'f1_session',
  id: 'race-id',
  startsAt: new Date('2026-12-13T13:00:00Z'),
  weekend: 'Abu Dhabi Grand Prix',
  sessionType: 'race',
};

const hidden = (event: BriefEvent): BriefResult => ({
  kind: 'hidden',
  event,
  revealsAt: new Date('2026-12-13T19:25:00Z'),
});

const fullBrief: Brief = {
  localDate: '2026-12-13',
  weather: {
    kind: 'available',
    locations: [
      { name: 'Home', isPrimary: true, forecast },
      { name: 'School', isPrimary: false, forecast: null },
    ],
  },
  deadlines: {
    dueToday: [deadline('Essay', '2026-12-13T22:59:00Z', 'PRPR')],
    overdue: [deadline('Report', '2026-12-11T22:59:00Z')],
    upcoming: [deadline('Quiz', '2026-12-15T09:00:00Z')],
    moreUpcoming: 2,
  },
  todaySport: { events: [race, { ...match, isHeadline: true }], mayBeOutdated: true },
  yesterdayResults: [
    hidden(match),
    { kind: 'score', event: match, score: { home: 7, away: 5, duration: 'REGULAR' } },
    { kind: 'podium', event: race, drivers: ['Driver A', 'Driver B', 'Driver C'] },
    { kind: 'missing', event: race },
  ],
};

describe('Telegram brief', () => {
  it('lists every section in order in Slovak', () => {
    expect(render(fullBrief).telegram).toStrictEqual({
      title: 'Dobré ráno · 13. 12. 2026',
      body: [
        'Počasie',
        '• Home: ☁️ 2 °C (0 až 6 °C), zrážky 40 %',
        '• School: Počasie nie je k dispozícii',
        '',
        'Termíny',
        '• dnes 23:59 · [PRPR] Essay',
        '• po termíne od 11. 12. 2026, 23:59 · Report',
        '• 15. 12. 2026, 10:00 · Quiz',
        '• +2 ďalšie',
        '',
        'Dnešný šport (môže byť neaktuálny)',
        '• 14:00 Abu Dhabi Grand Prix · Preteky',
        '• 18:30 Liverpool – Arsenal · Premier League · ⭐ zápas kola',
        '',
        'Včerajšie výsledky',
        '• Liverpool – Arsenal: výsledok skrytý',
        '• Liverpool – Arsenal 7:5',
        '• Abu Dhabi Grand Prix · Preteky: 1. Driver A, 2. Driver B, 3. Driver C',
        '• Abu Dhabi Grand Prix · Preteky: výsledok zatiaľ nie je k dispozícii',
      ].join('\n'),
      watchButtons: [{ eventId: 'match-id', label: '👀 Pozreté: Liverpool – Arsenal' }],
    });
  });

  it('lists every section in order in English', () => {
    expect(render(fullBrief, 'en').telegram).toStrictEqual({
      title: 'Good morning · 13 Dec 2026',
      body: [
        'Weather',
        '• Home: ☁️ 2 °C (0 to 6 °C), precipitation 40%',
        '• School: Weather is unavailable',
        '',
        'Deadlines',
        '• today 23:59 · [PRPR] Essay',
        '• overdue since 11 Dec 2026, 23:59 · Report',
        '• 15 Dec 2026, 10:00 · Quiz',
        '• +2 more',
        '',
        "Today's sport (may be outdated)",
        '• 14:00 Abu Dhabi Grand Prix · Race',
        '• 18:30 Liverpool – Arsenal · Premier League · ⭐ match of the round',
        '',
        "Yesterday's results",
        '• Liverpool – Arsenal: result hidden',
        '• Liverpool 7–5 Arsenal',
        '• Abu Dhabi Grand Prix · Race: 1. Driver A, 2. Driver B, 3. Driver C',
        '• Abu Dhabi Grand Prix · Race: result not available yet',
      ].join('\n'),
      watchButtons: [{ eventId: 'match-id', label: '👀 Watched: Liverpool – Arsenal' }],
    });
  });

  it.each([
    ['EXTRA_TIME', 'Liverpool – Arsenal 7:5 (po predĺžení)'],
    ['PENALTY_SHOOTOUT', 'Liverpool – Arsenal 7:5 (p. pk.)'],
  ] as const)('notes how a match was decided (%s)', (duration, text) => {
    const { telegram } = render({
      yesterdayResults: [{ kind: 'score', event: match, score: { home: 7, away: 5, duration } }],
    });

    expect(telegram.body).toBe(`Včerajšie výsledky\n• ${text}`);
  });

  it('cuts the longest list to fit the message limit and counts the rest', () => {
    const titles = Array.from({ length: 60 }, (_, index) => `${String(index)} ${'x'.repeat(190)}`);
    const { title, body } = render({ ...fullBrief, ...dueToday(titles) }).telegram;
    const listed = body.split('\n').filter((line) => line.includes('x'.repeat(190))).length;

    expect(`${title}\n\n${body}`.length).toBeLessThanOrEqual(4096);
    expect(listed).toBeGreaterThan(10);
    expect(body).toContain(`• +${String(60 - listed)} ďalších`);
    expect(body).toContain('Liverpool – Arsenal 7:5');
  });

  it('offers no Watched button for a hidden result that did not fit', () => {
    const results = Array.from({ length: 200 }, (_, index) =>
      hidden({ ...match, id: String(index) }),
    );
    const { body, watchButtons } = render({ yesterdayResults: results }).telegram;

    expect(watchButtons.length).toBeLessThan(200);
    expect(body.split('\n').filter((line) => line.includes('skrytý'))).toHaveLength(
      watchButtons.length,
    );
  });
});

describe('Web Push brief', () => {
  it.each([
    [
      'sk',
      'Dobré ráno · 1 termín · 1 zápas · 1× F1',
      [
        '☁️ 2 °C (0 až 6 °C), zrážky 40 %',
        'dnes 23:59 Essay',
        '14:00 Abu Dhabi Grand Prix · Preteky, 18:30 Liverpool – Arsenal',
      ],
    ],
    [
      'en',
      'Good morning · 1 deadline · 1 match · 1× F1',
      [
        '☁️ 2 °C (0 to 6 °C), precipitation 40%',
        'today 23:59 Essay',
        '14:00 Abu Dhabi Grand Prix · Race, 18:30 Liverpool – Arsenal',
      ],
    ],
  ] as const)('sums the day up (%s)', (locale, title, lines) => {
    const { webPush } = render(
      { ...fullBrief, ...dueToday(['Essay']), yesterdayResults: null },
      locale,
    );

    expect(webPush).toStrictEqual({ title, body: lines.join('\n') });
  });

  it.each([
    [1, '1 termín'],
    [2, '2 termíny'],
    [5, '5 termínov'],
  ])('counts %i deadlines in the title, with those that are not listed', (count, text) => {
    const { webPush } = render({
      deadlines: {
        dueToday: [],
        overdue: [],
        upcoming: [deadline('Quiz', '2026-12-15T09:00:00Z')],
        moreUpcoming: count - 1,
      },
    });

    expect(webPush.title).toBe(`Dobré ráno · ${text}`);
  });

  it('shows visible results and leaves hidden and missing ones out', () => {
    expect(render({ yesterdayResults: fullBrief.yesterdayResults }).webPush).toStrictEqual({
      title: 'Dobré ráno',
      body: 'Liverpool – Arsenal 7:5, Abu Dhabi Grand Prix · Preteky: 1. Driver A, 2. Driver B, 3. Driver C',
    });
  });

  it('stays within 180 characters and counts what is left out', () => {
    const titles = ['a', 'b', 'c'].map((letter) => letter.repeat(200));
    const { body } = render({ ...fullBrief, ...dueToday(titles) }).webPush;

    expect(body.length).toBeLessThanOrEqual(180);
    expect(body).toContain(`dnes 23:59 ${'a'.repeat(59)}…, +2 ďalšie`);
  });

  it('does not cut an emoji in half', () => {
    const { body } = render(dueToday([`${'a'.repeat(58)}🎓${'b'.repeat(10)}`])).webPush;

    expect(body).toBe(`dnes 23:59 ${'a'.repeat(58)}…`);
  });

  it('shows the weather of the primary location only', () => {
    const { body } = render({
      weather: {
        kind: 'available',
        locations: [
          { name: 'Home', isPrimary: true, forecast: null },
          { name: 'School', isPrimary: false, forecast },
        ],
      },
    }).webPush;

    expect(body).toBe('Dnes nie je nič naplánované.');
  });
});

describe('empty brief', () => {
  it.each([
    ['sk', 'Dobré ráno', 'Dobré ráno · 13. 12. 2026', 'Dnes nie je nič naplánované.'],
    ['en', 'Good morning', 'Good morning · 13 Dec 2026', 'Nothing scheduled today.'],
  ] as const)('says that nothing is scheduled (%s)', (locale, pushTitle, telegramTitle, body) => {
    expect(render({}, locale)).toStrictEqual({
      webPush: { title: pushTitle, body },
      telegram: { title: telegramTitle, body, watchButtons: [] },
    });
  });

  it('still says so when the weather is unavailable', () => {
    const { webPush, telegram } = render({ weather: { kind: 'unavailable' } });

    expect(webPush.body).toBe('Dnes nie je nič naplánované.');
    expect(telegram.body).toBe(
      'Počasie\n• Počasie nie je k dispozícii\n\nDnes nie je nič naplánované.',
    );
  });
});

describe('weather icon', () => {
  it.each([
    [0, '☀️'],
    [2, '⛅'],
    [48, '🌫️'],
    [57, '🌦️'],
    [65, '🌧️'],
    [77, '🌨️'],
    [82, '🌦️'],
    [86, '🌨️'],
    [99, '⛈️'],
    [42, '🌡️'],
  ])('starts the line of WMO code %i', (weatherCode, emoji) => {
    const { body } = render({
      weather: {
        kind: 'available',
        locations: [
          {
            name: 'Home',
            isPrimary: true,
            forecast: { ...forecast, weatherCode, precipitationProbability: null },
          },
        ],
      },
    }).webPush;

    expect(body).toBe(`${emoji} 2 °C (0 až 6 °C)`);
  });
});

describe('spoiler rule', () => {
  const renderYesterday = (watchedAt: Date | null): string => {
    const state = { isFollowed: true, status: 'finished', watchedAt } as const;
    const brief = composeBrief({
      generatedAt: new Date('2026-12-13T06:00:00Z'),
      now: new Date('2026-12-13T06:00:00Z'),
      zone,
      locations: [],
      deadlines: [],
      events: [
        {
          ...match,
          ...state,
          startsAt: new Date('2026-12-12T17:30:00Z'),
          finishedAt: new Date('2026-12-12T19:25:00Z'),
          score: { home: 7, away: 5, duration: 'PENALTY_SHOOTOUT' },
        },
        {
          ...race,
          ...state,
          startsAt: new Date('2026-12-12T13:00:00Z'),
          finishedAt: new Date('2026-12-12T14:40:00Z'),
          classification: [{ position: 1, driver: 'Driver A' }],
        },
      ],
      outdatedSports: [],
      spoiler: { enabled: { football: true, f1: true }, autoRevealHours: 24 },
    });
    return JSON.stringify(renderBrief({ brief, locale: 'sk', zone }));
  };

  it('never puts a hidden result into the push or Telegram message', () => {
    expect(renderYesterday(null)).not.toMatch(/7:5|p\. pk\.|Driver/);
  });

  it('puts the results into both messages once they are watched', () => {
    const rendered = renderYesterday(new Date('2026-12-12T21:00:00Z'));

    expect(rendered.match(/7:5 \(p\. pk\.\)/g)).toHaveLength(2);
    expect(rendered.match(/1\. Driver A/g)).toHaveLength(2);
  });
});
