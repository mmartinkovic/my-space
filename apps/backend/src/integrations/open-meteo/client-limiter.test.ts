import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOpenMeteoLimiter } from './client.ts';

// Own file: fake timers would also run the timers of fetch's connection pool from other tests.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const hourMs = 60 * 60 * 1_000;
/** A request counts once per location, and the app has at most 6. */
const callsPerRequest = 6;

describe('createOpenMeteoLimiter', () => {
  it('stays below the limits per minute, hour and day with 6 locations', async () => {
    const limiter = createOpenMeteoLimiter();
    const startedAt = performance.now();
    const times: number[] = [];
    // A caller that sends the next request as soon as the limiter lets it, for over a day.
    while (times.length < 1_500) {
      const permit = limiter.acquire();
      await vi.runAllTimersAsync();
      expect(await permit).toEqual({ granted: true });
      times.push(performance.now() - startedAt);
    }

    // The burst is at the start, so no window holds more requests than the first one.
    const callsWithin = (windowMs: number) =>
      times.filter((time) => time <= windowMs).length * callsPerRequest;
    expect(callsWithin(60_000)).toBeLessThan(600);
    expect(callsWithin(hourMs)).toBeLessThan(5_000);
    expect(callsWithin(24 * hourMs)).toBeLessThan(10_000);
  });
});
