import { describe, expect, it } from 'vitest';
import { telegramDeadlinesEnd } from './deadlines.ts';

describe('telegramDeadlinesEnd', () => {
  it.each([
    ['in the morning', '2026-03-01T06:00:00Z', '2026-03-15T23:00:00.000Z'],
    ['just before local midnight', '2026-03-01T22:59:59Z', '2026-03-15T23:00:00.000Z'],
    ['just after local midnight', '2026-03-01T23:00:00Z', '2026-03-16T23:00:00.000Z'],
    ['across the change to summer time', '2026-03-20T12:00:00Z', '2026-04-03T22:00:00.000Z'],
    ['across the change to winter time', '2026-10-20T12:00:00Z', '2026-11-03T23:00:00.000Z'],
  ])('ends with the 14th local day after today, asked %s', (_case, now, expected) => {
    expect(
      telegramDeadlinesEnd({ now: new Date(now), zone: 'Europe/Bratislava' }).toISOString(),
    ).toBe(expected);
  });
});
