import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOpenF1Limiter } from './client.ts';

// Own file: fake timers would also run the timers of fetch's connection pool from other tests.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createOpenF1Limiter', () => {
  it('lets through at most 2 requests per second and 25 per minute', async () => {
    const limiter = createOpenF1Limiter();
    const startedAt = performance.now();
    const times: number[] = [];
    // A caller that sends the next request as soon as the limiter lets it, for over 3 minutes.
    while (times.length < 90) {
      const permit = limiter.acquire();
      await vi.runAllTimersAsync();
      expect(await permit).toEqual({ granted: true });
      times.push(performance.now() - startedAt);
    }

    const mostWithin = (windowMs: number) =>
      Math.max(
        ...times.map((start) => times.filter((t) => t >= start && t <= start + windowMs).length),
      );
    expect(mostWithin(1_000)).toBe(2);
    expect(mostWithin(60_000)).toBeLessThanOrEqual(25);
  });
});
