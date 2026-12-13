import {
  formatDate,
  formatDateTime,
  formatTime,
  getDictionary,
  type Dictionary,
} from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { assertNever } from '../../assert-never.ts';
import type { ResultVisibility } from '../../spoiler/spoiler.ts';

/** A finished event's answer from the spoiler rule: the caller has to rule out `not-finished`. */
export type FinishedResultVisibility = Exclude<ResultVisibility, { kind: 'not-finished' }>;

export type FootballFixture = {
  homeTeam: string;
  awayTeam: string;
  /** Competition name, e.g. `Premier League`. */
  competition: string;
};

/** `football_match.score_duration` (DATA-MODEL.md). */
export type ScoreDuration = 'REGULAR' | 'EXTRA_TIME' | 'PENALTY_SHOOTOUT';

export type FootballScore = { home: number; away: number; duration: ScoreDuration };

/** Our `f1_session_type` enum (DATA-MODEL.md "Enums"). */
export type F1SessionType =
  'fp1' | 'fp2' | 'fp3' | 'sprint_qualifying' | 'sprint' | 'qualifying' | 'race';

export type F1Session = {
  /** Race weekend name, e.g. `Monaco Grand Prix`. */
  weekend: string;
  type: F1SessionType;
};

export type F1ResultRow = {
  /** `null` = not classified. */
  position: number | null;
  driver: string;
};

/** A sports notification with the event's current facts, loaded at send time. */
export type SportsNotification =
  | { type: 'football_kickoff'; fixture: FootballFixture; startsAt: Date }
  | {
      type: 'football_result';
      fixture: FootballFixture;
      visibility: FinishedResultVisibility;
      /** `null` while the provider has not delivered a score. */
      score: FootballScore | null;
    }
  | { type: 'f1_session_start'; session: F1Session; startsAt: Date }
  | {
      type: 'f1_result';
      session: F1Session;
      visibility: FinishedResultVisibility;
      classification: readonly F1ResultRow[];
    };

export type RenderSportsNotificationQuery = {
  notification: SportsNotification;
  locale: Locale;
  /** IANA zone the times are shown in. */
  zone: string;
  now: Date;
};

/** Plain text for both channels: the Telegram channel still has to escape it as HTML. */
export type RenderedNotification = {
  webPush: { title: string; body: string };
  telegram: {
    title: string;
    body: string;
    /** Label of the inline "Watched" button; `null` = no button. */
    watchButton: string | null;
  };
};

/** Classified drivers listed in an F1 result: the podium in a push, the top ten in Telegram. */
const PUSH_RESULT_ROWS = 3;
const TELEGRAM_RESULT_ROWS = 10;

type SportsTexts = Dictionary['sports'];

const sameOnBothChannels = (title: string, body: string): RenderedNotification => ({
  webPush: { title, body },
  telegram: { title, body, watchButton: null },
});

/** The local time of `startsAt`, with its date when that is not the local day of `now`. */
const startTime = (
  startsAt: Date,
  { locale, zone, now }: Omit<RenderSportsNotificationQuery, 'notification'>,
): string => {
  const start = { instant: startsAt, locale, timeZone: zone };
  const isToday = formatDate(start) === formatDate({ ...start, instant: now });
  return isToday ? formatTime(start) : formatDateTime(start);
};

const durationNote = (duration: ScoreDuration, texts: SportsTexts): string | null => {
  switch (duration) {
    case 'REGULAR':
      return null;
    case 'EXTRA_TIME':
      return texts.notifications.afterExtraTime;
    case 'PENALTY_SHOOTOUT':
      return texts.notifications.afterPenalties;
    default:
      return assertNever(duration);
  }
};

const footballScoreLine = (
  { homeTeam, awayTeam }: FootballFixture,
  score: FootballScore,
  texts: SportsTexts,
): string => {
  const result = texts.notifications.footballResult({
    home: homeTeam,
    away: awayTeam,
    homeScore: score.home,
    awayScore: score.away,
  });
  const note = durationNote(score.duration, texts);
  return note === null ? result : `${result} (${note})`;
};

const f1Title = ({ weekend, type }: F1Session, texts: SportsTexts): string =>
  `${weekend} · ${texts.f1Sessions[type]}`;

const classificationLines = (classification: readonly F1ResultRow[]): string[] =>
  classification
    .flatMap(({ position, driver }) => (position === null ? [] : [{ position, driver }]))
    .sort((a, b) => a.position - b.position)
    .map(({ position, driver }) => `${String(position)}. ${driver}`);

/** A result message that gives nothing away: both channels say only that it is over. */
const hiddenResult = (title: string, body: string, texts: SportsTexts): RenderedNotification => ({
  webPush: { title, body },
  telegram: { title, body, watchButton: texts.notifications.watched },
});

const renderFootballResult = (
  { fixture, visibility, score }: Extract<SportsNotification, { type: 'football_result' }>,
  texts: SportsTexts,
): RenderedNotification => {
  const title = fixture.competition;
  const finished = texts.notifications.footballFinished({
    home: fixture.homeTeam,
    away: fixture.awayTeam,
  });
  if (visibility.kind === 'hidden') {
    return hiddenResult(title, finished, texts);
  }
  return sameOnBothChannels(
    title,
    score === null ? finished : footballScoreLine(fixture, score, texts),
  );
};

const renderF1Result = (
  { session, visibility, classification }: Extract<SportsNotification, { type: 'f1_result' }>,
  texts: SportsTexts,
): RenderedNotification => {
  const title = f1Title(session, texts);
  const available = texts.notifications.f1ResultsAvailable;
  if (visibility.kind === 'hidden') {
    return hiddenResult(title, available, texts);
  }
  const lines = classificationLines(classification);
  if (lines.length === 0) {
    return sameOnBothChannels(title, available);
  }
  return {
    webPush: { title, body: lines.slice(0, PUSH_RESULT_ROWS).join(', ') },
    telegram: {
      title,
      body: lines.slice(0, TELEGRAM_RESULT_ROWS).join('\n'),
      watchButton: null,
    },
  };
};

/**
 * Texts of a sports notification for both channels, rendered at send time (ARCHITECTURE.md §5).
 * A result the spoiler rule hides never reaches the output: the message only says that the event
 * is over, and the Telegram variant gets the "Watched" button.
 */
export const renderSportsNotification = ({
  notification,
  ...context
}: RenderSportsNotificationQuery): RenderedNotification => {
  const texts = getDictionary(context.locale).sports;
  switch (notification.type) {
    case 'football_kickoff': {
      const { homeTeam, awayTeam, competition } = notification.fixture;
      const time = startTime(notification.startsAt, context);
      return sameOnBothChannels(
        texts.notifications.teams({ home: homeTeam, away: awayTeam }),
        `${texts.notifications.kickoff({ time })} · ${competition}`,
      );
    }
    case 'football_result':
      return renderFootballResult(notification, texts);
    case 'f1_session_start':
      return sameOnBothChannels(
        f1Title(notification.session, texts),
        texts.notifications.sessionStart({ time: startTime(notification.startsAt, context) }),
      );
    case 'f1_result':
      return renderF1Result(notification, texts);
    default:
      return assertNever(notification);
  }
};
