import {
  formatDate,
  formatDateTime,
  formatTime,
  getDictionary,
  type Dictionary,
} from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { toUtcInstant } from '../time/zone.ts';
import {
  isBriefEmpty,
  type Brief,
  type BriefDeadline,
  type BriefEvent,
  type BriefForecast,
  type BriefResult,
} from './compose.ts';
import { weatherEmoji } from './weather-emoji.ts';

/** Length limit of the push body (features/morning-brief.md "Rules"). */
const PUSH_BODY_MAX_LENGTH = 180;
/** Keeps one long deadline title from crowding the rest out of the push body. */
const PUSH_DEADLINE_MAX_LENGTH = 60;
/** Text limit of a Telegram message (DATA-SOURCES.md §6); markup does not count. */
const TELEGRAM_MAX_LENGTH = 4096;
/** What the channel puts between the title and the body. */
const TELEGRAM_TITLE_SEPARATOR = '\n\n';

export type RenderBriefQuery = {
  brief: Brief;
  locale: Locale;
  /** IANA zone the times are shown in. */
  zone: string;
};

/** Inline button that marks an event with a hidden result as watched. */
export type BriefWatchButton = { eventId: string; label: string };

/** Plain text for both channels: the Telegram channel still has to escape it as HTML. */
export type RenderedBrief = {
  webPush: { title: string; body: string };
  telegram: { title: string; body: string; watchButtons: readonly BriefWatchButton[] };
};

type Context = { locale: Locale; zone: string; texts: Dictionary };

type Line = { text: string; watchButton: BriefWatchButton | null };

/** One list of a message. `omitted` counts the entries that are not among the `lines`. */
type LineList = { lines: readonly Line[]; omitted: number };

type Section = LineList & { heading: string };

const plainLine = (text: string): Line => ({ text, watchButton: null });

/** Cuts a text to `maxLength` UTF-16 units including the ellipsis, never inside a character. */
const shorten = (text: string, maxLength: number): string =>
  text.length <= maxLength
    ? text
    : `${text.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;

type FitQuery<List extends LineList> = {
  lists: readonly List[];
  format: (lists: readonly List[]) => string;
  maxLength: number;
};

/** Moves entries from the end of the longest lists to `omitted` until the formatted text fits. */
const fitLists = <List extends LineList>(query: FitQuery<List>): readonly List[] => {
  const { format, maxLength } = query;
  let fitted = query.lists;
  while (format(fitted).length > maxLength && fitted.some(({ lines }) => lines.length > 0)) {
    const mostLines = Math.max(...fitted.map(({ lines }) => lines.length));
    // Of equally long lists the later one gives way: the brief starts with what matters most.
    const longest = fitted.findLastIndex(({ lines }) => lines.length === mostLines);
    fitted = fitted.map((list, index) =>
      index === longest
        ? { ...list, lines: list.lines.slice(0, -1), omitted: list.omitted + 1 }
        : list,
    );
  }
  return fitted;
};

/** Whole degrees; adding zero turns the `-0` of a rounded -0.4 into `0`. */
const roundDegrees = (temperature: number): number => Math.round(temperature) + 0;

const forecastText = (forecast: BriefForecast, { texts }: Context): string => {
  const { weather } = texts.brief;
  const temperatures = weather.temperatures({
    temperature: roundDegrees(forecast.temperature),
    min: roundDegrees(forecast.minTemperature),
    max: roundDegrees(forecast.maxTemperature),
  });
  const percent = forecast.precipitationProbability;
  const details =
    percent === null ? temperatures : `${temperatures}, ${weather.precipitation({ percent })}`;
  return `${weatherEmoji(forecast.weatherCode)} ${details}`;
};

const deadlineLabel = ({ subjectCode, title }: BriefDeadline): string =>
  subjectCode === null ? title : `[${subjectCode}] ${title}`;

type LabelledDeadline = { when: string; label: string };

/** Deadlines in the order of the brief: due today, overdue, next days. */
const listDeadlines = (
  { dueToday, overdue, upcoming }: NonNullable<Brief['deadlines']>,
  { locale, zone, texts }: Context,
): LabelledDeadline[] => {
  const { deadlines } = texts.brief;
  const dueDateTime = ({ dueAt }: BriefDeadline): string =>
    formatDateTime({ instant: dueAt, locale, timeZone: zone });
  return [
    ...dueToday.map((deadline) => ({
      when: deadlines.today({
        time: formatTime({ instant: deadline.dueAt, locale, timeZone: zone }),
      }),
      label: deadlineLabel(deadline),
    })),
    ...overdue.map((deadline) => ({
      when: deadlines.overdue({ date: dueDateTime(deadline) }),
      label: deadlineLabel(deadline),
    })),
    ...upcoming.map((deadline) => ({
      when: dueDateTime(deadline),
      label: deadlineLabel(deadline),
    })),
  ];
};

const eventName = (event: BriefEvent, { texts }: Context): string =>
  event.kind === 'football_match'
    ? texts.sports.notifications.teams({ home: event.homeTeam, away: event.awayTeam })
    : `${event.weekend} · ${texts.sports.f1Sessions[event.sessionType]}`;

const scheduleText = (event: BriefEvent, context: Context): string => {
  const time = formatTime({
    instant: event.startsAt,
    locale: context.locale,
    timeZone: context.zone,
  });
  return `${time} ${eventName(event, context)}`;
};

/** The schedule line with the competition and the headline mark, for the full brief. */
const scheduleDetailText = (event: BriefEvent, context: Context): string => {
  const schedule = scheduleText(event, context);
  if (event.kind === 'f1_session') {
    return schedule;
  }
  const details = `${schedule} · ${event.competition}`;
  return event.isHeadline ? `${details} · ${context.texts.brief.sport.headline}` : details;
};

type ScoreResult = Extract<BriefResult, { kind: 'score' }>;

const scoreText = ({ event, score }: ScoreResult, { texts }: Context): string => {
  const { footballResult, afterExtraTime, afterPenalties } = texts.sports.notifications;
  const notes = {
    REGULAR: null,
    EXTRA_TIME: afterExtraTime,
    PENALTY_SHOOTOUT: afterPenalties,
  } satisfies Record<ScoreResult['score']['duration'], string | null>;
  const result = footballResult({
    home: event.homeTeam,
    away: event.awayTeam,
    homeScore: score.home,
    awayScore: score.away,
  });
  const note = notes[score.duration];
  return note === null ? result : `${result} (${note})`;
};

type PodiumResult = Extract<BriefResult, { kind: 'podium' }>;

const podiumText = ({ event, drivers }: PodiumResult, context: Context): string => {
  const places = drivers.map((driver, index) => `${String(index + 1)}. ${driver}`);
  return `${eventName(event, context)}: ${places.join(', ')}`;
};

const resultLine = (result: BriefResult, context: Context): Line => {
  const { results } = context.texts.brief;
  if (result.kind === 'score') {
    return plainLine(scoreText(result, context));
  }
  if (result.kind === 'podium') {
    return plainLine(podiumText(result, context));
  }
  const name = eventName(result.event, context);
  if (result.kind === 'missing') {
    return plainLine(`${name}: ${results.missing}`);
  }
  return {
    text: `${name}: ${results.hidden}`,
    watchButton: {
      eventId: result.event.id,
      label: `${context.texts.sports.notifications.watched}: ${name}`,
    },
  };
};

const weatherLines = (weather: NonNullable<Brief['weather']>, context: Context): Line[] => {
  const { unavailable } = context.texts.brief.weather;
  if (weather.kind === 'unavailable') {
    return [plainLine(unavailable)];
  }
  return weather.locations.map(({ name, forecast }) =>
    plainLine(`${name}: ${forecast === null ? unavailable : forecastText(forecast, context)}`),
  );
};

const telegramSections = (
  { weather, deadlines, todaySport, yesterdayResults }: Brief,
  context: Context,
): Section[] => {
  const texts = context.texts.brief;
  const sections: (Section | null)[] = [
    weather && {
      heading: texts.weather.title,
      lines: weatherLines(weather, context),
      omitted: 0,
    },
    deadlines && {
      heading: texts.deadlines.title,
      lines: listDeadlines(deadlines, context).map(({ when, label }) =>
        plainLine(`${when} · ${label}`),
      ),
      omitted: deadlines.moreUpcoming,
    },
    todaySport && {
      heading: todaySport.mayBeOutdated
        ? `${texts.sport.title} (${texts.sport.mayBeOutdated})`
        : texts.sport.title,
      lines: todaySport.events.map((event) => plainLine(scheduleDetailText(event, context))),
      omitted: 0,
    },
    yesterdayResults && {
      heading: texts.results.title,
      lines: yesterdayResults.map((result) => resultLine(result, context)),
      omitted: 0,
    },
  ];
  return sections.filter((section) => section !== null);
};

/** The lines of a list, closed by "+N more" when some entries are left out. */
const listedLines = ({ lines, omitted }: LineList, { texts }: Context): string[] => [
  ...lines.map(({ text }) => text),
  ...(omitted === 0 ? [] : [texts.brief.more({ count: omitted })]),
];

const renderTelegram = (brief: Brief, context: Context): RenderedBrief['telegram'] => {
  const { locale, zone, texts } = context;
  const noon = toUtcInstant({ localDate: brief.localDate, localTime: '12:00', zone });
  const title = `${texts.brief.greeting} · ${formatDate({ instant: noon, locale, timeZone: zone })}`;
  const closing = isBriefEmpty(brief) ? [texts.brief.nothingScheduled] : [];
  const format = (sections: readonly Section[]): string =>
    [
      ...sections.map((section) =>
        [section.heading, ...listedLines(section, context).map((line) => `• ${line}`)].join('\n'),
      ),
      ...closing,
    ].join('\n\n');
  const sections = fitLists({
    lists: telegramSections(brief, context),
    format,
    maxLength: TELEGRAM_MAX_LENGTH - title.length - TELEGRAM_TITLE_SEPARATOR.length,
  });
  return {
    title,
    body: format(sections),
    watchButtons: sections.flatMap(({ lines }) =>
      lines.flatMap(({ watchButton }) => (watchButton === null ? [] : [watchButton])),
    ),
  };
};

/** "Good morning" with the number of deadlines, matches and F1 sessions; zeros are left out. */
const pushTitle = ({ deadlines, todaySport }: Brief, { texts }: Context): string => {
  const { counts, greeting } = texts.brief;
  const deadlineCount =
    deadlines === null
      ? 0
      : deadlines.dueToday.length +
        deadlines.overdue.length +
        deadlines.upcoming.length +
        deadlines.moreUpcoming;
  const events = todaySport?.events ?? [];
  const matchCount = events.filter(({ kind }) => kind === 'football_match').length;
  const sessionCount = events.length - matchCount;
  return [
    greeting,
    ...(deadlineCount === 0 ? [] : [counts.deadlines({ count: deadlineCount })]),
    ...(matchCount === 0 ? [] : [counts.matches({ count: matchCount })]),
    ...(sessionCount === 0 ? [] : [counts.f1Sessions({ count: sessionCount })]),
  ].join(' · ');
};

const primaryForecast = (weather: Brief['weather']): BriefForecast | null =>
  weather?.kind === 'available'
    ? (weather.locations.find(({ isPrimary }) => isPrimary)?.forecast ?? null)
    : null;

/** Summary lists without headings; hidden and missing results are left out. */
const pushLists = (brief: Brief, context: Context): LineList[] => {
  const forecast = primaryForecast(brief.weather);
  const deadlines =
    brief.deadlines === null
      ? []
      : listDeadlines(brief.deadlines, context).map(
          ({ when, label }) => `${when} ${shorten(label, PUSH_DEADLINE_MAX_LENGTH)}`,
        );
  const events = (brief.todaySport?.events ?? []).map((event) => scheduleText(event, context));
  const results = (brief.yesterdayResults ?? [])
    .filter(({ kind }) => kind === 'score' || kind === 'podium')
    .map((result) => resultLine(result, context).text);
  return [
    { texts: forecast === null ? [] : [forecastText(forecast, context)], omitted: 0 },
    { texts: deadlines, omitted: brief.deadlines?.moreUpcoming ?? 0 },
    { texts: events, omitted: 0 },
    { texts: results, omitted: 0 },
  ].map(({ texts, omitted }) => ({
    lines: texts.map((text) => plainLine(shorten(text, PUSH_BODY_MAX_LENGTH))),
    omitted,
  }));
};

const renderPush = (brief: Brief, context: Context): RenderedBrief['webPush'] => {
  const format = (lists: readonly LineList[]): string =>
    lists
      .filter(({ lines }) => lines.length > 0)
      .map((list) => listedLines(list, context).join(', '))
      .join('\n');
  const lists = fitLists({
    lists: pushLists(brief, context),
    format,
    maxLength: PUSH_BODY_MAX_LENGTH,
  });
  // Without any line nothing is on today: at most a result that the push must not mention.
  return {
    title: pushTitle(brief, context),
    body: format(lists) || context.texts.brief.nothingScheduled,
  };
};

/**
 * Texts of the morning brief for both channels: a short summary for Web Push and the full brief
 * for Telegram. Results come from `composeBrief`, which has applied the spoiler rule: a hidden one
 * is left out of the push, and Telegram gets a line without the result and a "Watched" button.
 */
export const renderBrief = ({ brief, locale, zone }: RenderBriefQuery): RenderedBrief => {
  const context = { locale, zone, texts: getDictionary(locale) };
  return { webPush: renderPush(brief, context), telegram: renderTelegram(brief, context) };
};
