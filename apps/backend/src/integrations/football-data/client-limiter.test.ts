import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFootballDataLimiter } from './client.ts';

// Own file: fake timers would also run the timers of fetch's connection pool from other tests.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createFootballDataLimiter', () => {
  it('lets a daily sync through at once and stays at or below 8 requests per minute', async () => {
    const limiter = createFootballDataLimiter();
    const startedAt = performance.now();
    const times: number[] = [];
    // A caller that sends the next request as soon as the limiter lets it.
    while (times.length < 40) {
      const permit = limiter.acquire();
      await vi.runAllTimersAsync();
      expect(await permit).toEqual({ granted: true });
      times.push(performance.now() - startedAt);
    }

    expect(times.slice(0, 3)).toEqual([0, 0, 0]);
    const mostWithinMinute = Math.max(
      ...times.map((start) => times.filter((t) => t >= start && t <= start + 60_000).length),
    );
    expect(mostWithinMinute).toBeLessThanOrEqual(8);
  });
});
