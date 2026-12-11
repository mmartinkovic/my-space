/** Default of the `spoiler_auto_reveal_hours` setting. */
export const DEFAULT_AUTO_REVEAL_HOURS = 24;

const MS_PER_HOUR = 60 * 60 * 1000;

/** The facts about a sport event that decide whether its result may be shown. */
export type SpoilerEvent = {
  /** Followed events (favourite-team matches, PL headline match, F1 sessions) are protected. */
  isFollowed: boolean;
  /** Set once the provider marks the event finished; `null` while it is not. */
  finishedAt: Date | null;
};

export type ResultVisibilityQuery = {
  event: SpoilerEvent;
  /** Spoiler mode setting for the event's sport. */
  spoilerEnabledForSport: boolean;
  /** When the owner marked the event watched (`event_watch`); `null` when not watched. */
  watchedAt: Date | null;
  now: Date;
  /** `spoiler_auto_reveal_hours`: whole hours after `finishedAt` when a hidden result reveals itself. */
  autoRevealHours: number;
};

export type ResultVisibility =
  { kind: 'visible' } | { kind: 'hidden'; revealsAt: Date } | { kind: 'not-finished' };

const assertValidInstant = (name: string, instant: Date): void => {
  if (Number.isNaN(instant.getTime())) {
    throw new RangeError(`${name} is not a valid instant`);
  }
};

const assertValidAutoRevealHours = (hours: number): void => {
  if (!Number.isInteger(hours) || hours < 1) {
    throw new RangeError(`Auto-reveal must be a whole number of hours ≥ 1: ${String(hours)}`);
  }
};

/**
 * The spoiler rule (features/spoiler-mode.md "Rule"), the single place that decides whether a
 * result may be shown. A finished event's result is visible when the event is not followed, spoiler
 * mode is off for its sport, the owner watched it, or `now` has reached `finishedAt` plus
 * `autoRevealHours` (absolute hours, so a DST change does not move the reveal). Otherwise it is
 * hidden until that instant. An event without `finishedAt` is `not-finished`, whatever else holds.
 *
 * @throws RangeError for `autoRevealHours` that is not a whole number ≥ 1, or an invalid `now`
 * or `finishedAt`.
 */
export const resolveResultVisibility = (query: ResultVisibilityQuery): ResultVisibility => {
  const { event, spoilerEnabledForSport, watchedAt, now, autoRevealHours } = query;
  assertValidAutoRevealHours(autoRevealHours);
  assertValidInstant('now', now);
  if (event.finishedAt === null) {
    return { kind: 'not-finished' };
  }
  assertValidInstant('finishedAt', event.finishedAt);
  if (!event.isFollowed || !spoilerEnabledForSport || watchedAt !== null) {
    return { kind: 'visible' };
  }
  const revealsAt = new Date(event.finishedAt.getTime() + autoRevealHours * MS_PER_HOUR);
  return now >= revealsAt ? { kind: 'visible' } : { kind: 'hidden', revealsAt };
};
