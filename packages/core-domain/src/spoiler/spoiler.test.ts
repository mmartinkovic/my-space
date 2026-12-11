import { describe, expect, it } from 'vitest';
import { DEFAULT_AUTO_REVEAL_HOURS, resolveResultVisibility } from './spoiler.ts';
import type { ResultVisibility, ResultVisibilityQuery } from './spoiler.ts';

const finishedAt = new Date('2026-12-12T17:00:00Z');
const revealsAt = new Date('2026-12-13T17:00:00Z');
const beforeReveal = new Date('2026-12-13T16:59:59.999Z');
const afterReveal = new Date('2026-12-14T09:00:00Z');
const watchedAt = new Date('2026-12-12T20:00:00Z');

const baseQuery: ResultVisibilityQuery = {
  event: { isFollowed: true, finishedAt },
  spoilerEnabledForSport: true,
  watchedAt: null,
  now: new Date('2026-12-12T18:00:00Z'),
  autoRevealHours: DEFAULT_AUTO_REVEAL_HOURS,
};

const visible: ResultVisibility = { kind: 'visible' };
const hidden: ResultVisibility = { kind: 'hidden', revealsAt };
const notFinished: ResultVisibility = { kind: 'not-finished' };

describe('resolveResultVisibility', () => {
  it.each<[string, boolean, boolean, Date | null, Date, ResultVisibility]>([
    // [case, isFollowed, spoilerEnabledForSport, watchedAt, now, expected]
    [
      'followed, spoiler on, not watched, 1 h after finish',
      true,
      true,
      null,
      baseQuery.now,
      hidden,
    ],
    [
      'followed, spoiler on, not watched, 1 ms before reveal',
      true,
      true,
      null,
      beforeReveal,
      hidden,
    ],
    ['followed, spoiler on, not watched, exactly at reveal', true, true, null, revealsAt, visible],
    ['followed, spoiler on, not watched, after reveal', true, true, null, afterReveal, visible],
    ['followed, spoiler on, watched, before reveal', true, true, watchedAt, baseQuery.now, visible],
    ['followed, spoiler on, watched, after reveal', true, true, watchedAt, afterReveal, visible],
    [
      'followed, spoiler off, not watched, before reveal',
      true,
      false,
      null,
      baseQuery.now,
      visible,
    ],
    [
      'followed, spoiler off, watched, before reveal',
      true,
      false,
      watchedAt,
      baseQuery.now,
      visible,
    ],
    [
      'not followed, spoiler on, not watched, before reveal',
      false,
      true,
      null,
      baseQuery.now,
      visible,
    ],
    [
      'not followed, spoiler off, not watched, before reveal',
      false,
      false,
      null,
      baseQuery.now,
      visible,
    ],
    [
      'not followed, spoiler on, watched, before reveal',
      false,
      true,
      watchedAt,
      baseQuery.now,
      visible,
    ],
  ])('finished event: %s', (_case, isFollowed, spoilerEnabledForSport, watched, now, expected) => {
    expect(
      resolveResultVisibility({
        ...baseQuery,
        event: { isFollowed, finishedAt },
        spoilerEnabledForSport,
        watchedAt: watched,
        now,
      }),
    ).toEqual(expected);
  });

  it.each<[string, boolean, boolean, Date | null, Date]>([
    // [case, isFollowed, spoilerEnabledForSport, watchedAt, now]
    ['followed, spoiler on, not watched', true, true, null, baseQuery.now],
    ['followed, spoiler on, watched', true, true, watchedAt, baseQuery.now],
    ['followed, spoiler off', true, false, null, baseQuery.now],
    ['not followed', false, true, null, baseQuery.now],
    ['long past the would-be reveal', true, true, null, afterReveal],
  ])(
    'event without finishedAt is not-finished: %s',
    (_case, isFollowed, spoilerEnabledForSport, watched, now) => {
      expect(
        resolveResultVisibility({
          ...baseQuery,
          event: { isFollowed, finishedAt: null },
          spoilerEnabledForSport,
          watchedAt: watched,
          now,
        }),
      ).toEqual(notFinished);
    },
  );

  it.each([
    [1, '2026-12-12T18:00:00.000Z'],
    [48, '2026-12-14T17:00:00.000Z'],
  ])('reveals %i h after the finish', (autoRevealHours, expected) => {
    const result = resolveResultVisibility({
      ...baseQuery,
      now: new Date('2026-12-12T17:30:00Z'),
      autoRevealHours,
    });
    expect(result).toEqual({ kind: 'hidden', revealsAt: new Date(expected) });
  });

  it('counts absolute hours across a DST change', () => {
    // Finished Saturday 2027-10-30 22:00 CEST; clocks go back at 03:00 the next night.
    const result = resolveResultVisibility({
      ...baseQuery,
      event: { isFollowed: true, finishedAt: new Date('2027-10-30T20:00:00Z') },
      now: new Date('2027-10-31T10:00:00Z'),
    });
    expect(result).toEqual({ kind: 'hidden', revealsAt: new Date('2027-10-31T20:00:00Z') });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects auto-reveal of %s hours',
    (autoRevealHours) => {
      expect(() => resolveResultVisibility({ ...baseQuery, autoRevealHours })).toThrow(RangeError);
    },
  );

  it('rejects an invalid now', () => {
    expect(() => resolveResultVisibility({ ...baseQuery, now: new Date(Number.NaN) })).toThrow(
      RangeError,
    );
  });

  it('rejects an invalid finishedAt', () => {
    expect(() =>
      resolveResultVisibility({
        ...baseQuery,
        event: { isFollowed: true, finishedAt: new Date(Number.NaN) },
      }),
    ).toThrow(RangeError);
  });
});
