/** Our `event_status` enum (DATA-MODEL.md "Enums"). */
export type EventStatus = 'scheduled' | 'live' | 'finished' | 'postponed' | 'cancelled';

export type PolledMatch = {
  kickoffAt: Date;
  status: EventStatus;
};

export type MatchdayPollingQuery = {
  now: Date;
  /** Followed matches only; the caller filters by `is_followed`. */
  matches: readonly PolledMatch[];
};

export type PollingIntervalMinutes = 5 | 15;

export type PollingCadence =
  { kind: 'idle' } | { kind: 'poll'; everyMinutes: PollingIntervalMinutes };

export type MatchdayPollDueQuery = MatchdayPollingQuery & {
  /** Start of the last matchday poll, `null` when there was none. */
  lastPolledAt: Date | null;
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const FAST_WINDOW_MS = 3 * HOUR_MS;
const MAX_WINDOW_MS = 8 * HOUR_MS;
const FAST_INTERVAL: PollingIntervalMinutes = 5;
const SLOW_INTERVAL: PollingIntervalMinutes = 15;

const isSettled = (status: EventStatus): boolean =>
  status === 'finished' || status === 'postponed' || status === 'cancelled';

const intervalFor = (match: PolledMatch, now: Date): PollingIntervalMinutes | null => {
  if (isSettled(match.status)) {
    return null;
  }
  const sinceKickoff = now.getTime() - match.kickoffAt.getTime();
  if (sinceKickoff < 0 || sinceKickoff > MAX_WINDOW_MS) {
    return null;
  }
  return sinceKickoff <= FAST_WINDOW_MS ? FAST_INTERVAL : SLOW_INTERVAL;
};

/**
 * How often the matchday endpoint should be polled at `now` (DATA-SOURCES.md §2): every 5 min
 * while an unsettled followed match is in `[kickoff, kickoff + 3 h]`, every 15 min while one is
 * in `(kickoff + 3 h, kickoff + 8 h]`, otherwise not at all. The shortest interval of all matches
 * wins. A match stops counting once it is `finished`, `postponed` or `cancelled`.
 */
export const matchdayPollingCadence = ({ now, matches }: MatchdayPollingQuery): PollingCadence => {
  const intervals = matches
    .map((match) => intervalFor(match, now))
    .filter((interval) => interval !== null);
  if (intervals.length === 0) {
    return { kind: 'idle' };
  }
  return {
    kind: 'poll',
    everyMinutes: intervals.includes(FAST_INTERVAL) ? FAST_INTERVAL : SLOW_INTERVAL,
  };
};

const slotOf = (instant: Date, everyMinutes: PollingIntervalMinutes): number =>
  Math.floor(instant.getTime() / (everyMinutes * MINUTE_MS));

/**
 * Gate for a job that ticks every 5 min: a poll is due when the cadence is not idle and `now`
 * lies in a later interval slot (aligned to the Unix epoch, so 15-min slots start at :00, :15,
 * :30, :45) than `lastPolledAt`. Slots instead of elapsed time keep the next tick from being
 * skipped when the previous poll started a few seconds late.
 */
export const isMatchdayPollDue = (query: MatchdayPollDueQuery): boolean => {
  const cadence = matchdayPollingCadence(query);
  if (cadence.kind === 'idle') {
    return false;
  }
  return (
    query.lastPolledAt === null ||
    slotOf(query.now, cadence.everyMinutes) > slotOf(query.lastPolledAt, cadence.everyMinutes)
  );
};
