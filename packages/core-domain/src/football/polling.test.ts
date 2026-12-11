import { describe, expect, it } from 'vitest';
import { isMatchdayPollDue, matchdayPollingCadence } from './polling.ts';
import type { EventStatus, PolledMatch, PollingCadence } from './polling.ts';

const kickoffAt = new Date('2027-03-28T15:00:00Z');

const match = (status: EventStatus, kickoff: Date = kickoffAt): PolledMatch => ({
  kickoffAt: kickoff,
  status,
});

const idle: PollingCadence = { kind: 'idle' };
const fast: PollingCadence = { kind: 'poll', everyMinutes: 5 };
const slow: PollingCadence = { kind: 'poll', everyMinutes: 15 };

describe('matchdayPollingCadence', () => {
  it.each([
    ['one millisecond before kickoff', '2027-03-28T14:59:59.999Z', idle],
    ['at kickoff', '2027-03-28T15:00:00Z', fast],
    ['during the first half', '2027-03-28T15:30:00Z', fast],
    ['exactly kickoff + 3 h', '2027-03-28T18:00:00Z', fast],
    ['one millisecond after kickoff + 3 h', '2027-03-28T18:00:00.001Z', slow],
    ['kickoff + 5 h', '2027-03-28T20:00:00Z', slow],
    ['exactly kickoff + 8 h', '2027-03-28T23:00:00Z', slow],
    ['one millisecond after kickoff + 8 h', '2027-03-28T23:00:00.001Z', idle],
    ['the next day', '2027-03-29T15:00:00Z', idle],
  ])('follows the window of an unfinished match (%s)', (_case, now, expected) => {
    expect(matchdayPollingCadence({ now: new Date(now), matches: [match('live')] })).toEqual(
      expected,
    );
  });

  it.each<[EventStatus, PollingCadence, PollingCadence]>([
    ['scheduled', fast, slow],
    ['live', fast, slow],
    ['finished', idle, idle],
    ['postponed', idle, idle],
    ['cancelled', idle, idle],
  ])('treats a %s match inside the window as %o / %o', (status, inFastWindow, inSlowWindow) => {
    expect(
      matchdayPollingCadence({ now: new Date('2027-03-28T16:00:00Z'), matches: [match(status)] }),
    ).toEqual(inFastWindow);
    expect(
      matchdayPollingCadence({ now: new Date('2027-03-28T19:00:00Z'), matches: [match(status)] }),
    ).toEqual(inSlowWindow);
  });

  it('is idle without followed matches', () => {
    expect(matchdayPollingCadence({ now: kickoffAt, matches: [] })).toEqual(idle);
  });

  it.each<[string, PolledMatch[], PollingCadence]>([
    [
      'a later match in its fast window beats an overrunning one',
      [match('live'), match('scheduled', new Date('2027-03-28T17:30:00Z'))],
      fast,
    ],
    [
      'a finished match does not mask an overrunning one',
      [match('live'), match('finished', new Date('2027-03-28T17:30:00Z'))],
      slow,
    ],
    [
      'a match that has not kicked off yet does not count',
      [match('live'), match('scheduled', new Date('2027-03-28T20:00:00Z'))],
      slow,
    ],
    [
      'all matches settled',
      [match('finished'), match('postponed', new Date('2027-03-28T17:30:00Z'))],
      idle,
    ],
  ])('takes the shortest interval over all matches (%s)', (_case, matches, expected) => {
    expect(matchdayPollingCadence({ now: new Date('2027-03-28T19:00:00Z'), matches })).toEqual(
      expected,
    );
  });
});

describe('isMatchdayPollDue', () => {
  const due = (now: string, lastPolledAt: string | null, matches = [match('live')]): boolean =>
    isMatchdayPollDue({
      now: new Date(now),
      matches,
      lastPolledAt: lastPolledAt === null ? null : new Date(lastPolledAt),
    });

  it.each<[string, string, string | null, boolean]>([
    ['first poll of the matchday', '2027-03-28T15:00:05Z', null, true],
    ['next 5-min tick', '2027-03-28T15:05:00.200Z', '2027-03-28T15:00:01Z', true],
    [
      'tick under 5 min after a late poll',
      '2027-03-28T15:10:00.100Z',
      '2027-03-28T15:05:02Z',
      true,
    ],
    ['second tick within the same slot', '2027-03-28T15:07:00Z', '2027-03-28T15:05:00Z', false],
    ['tick after a missed one', '2027-03-28T15:20:00Z', '2027-03-28T15:05:00Z', true],
  ])('polls once per 5-min slot in the fast window (%s)', (_case, now, last, expected) => {
    expect(due(now, last)).toBe(expected);
  });

  it.each<[string, string, string, boolean]>([
    ['first tick of the slow window', '2027-03-28T18:05:00Z', '2027-03-28T18:00:00Z', false],
    ['tick at :10', '2027-03-28T18:10:00Z', '2027-03-28T18:00:00Z', false],
    ['tick at :15', '2027-03-28T18:15:00Z', '2027-03-28T18:00:00Z', true],
    ['tick at :20 after polling at :15', '2027-03-28T18:20:00Z', '2027-03-28T18:15:01Z', false],
    ['tick at :30 after polling at :15', '2027-03-28T18:30:00Z', '2027-03-28T18:15:01Z', true],
  ])('polls once per 15-min slot in the slow window (%s)', (_case, now, last, expected) => {
    expect(due(now, last)).toBe(expected);
  });

  it.each<[string, string, string | null, PolledMatch[]]>([
    ['before kickoff', '2027-03-28T14:55:00Z', null, [match('scheduled')]],
    ['after kickoff + 8 h', '2027-03-28T23:05:00Z', '2027-03-28T23:00:00Z', [match('live')]],
    [
      'once the match is finished',
      '2027-03-28T17:00:00Z',
      '2027-03-28T16:55:00Z',
      [match('finished')],
    ],
    ['without followed matches', '2027-03-28T17:00:00Z', null, []],
  ])('is never due when idle (%s)', (_case, now, last, matches) => {
    expect(due(now, last, matches)).toBe(false);
  });

  it('is not due when the last poll lies in the future (clock skew)', () => {
    expect(due('2027-03-28T15:05:00Z', '2027-03-28T15:10:00Z')).toBe(false);
  });
});
