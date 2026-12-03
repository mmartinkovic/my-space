import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLimiter, type Limiter, type TokenBucket } from './limiter.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Asks for `count` permits at once and returns when (ms from now) each was granted. */
const grantTimes = async (limiter: Limiter, count: number): Promise<number[]> => {
  const startedAt = performance.now();
  const times: number[] = [];
  const requests = Array.from({ length: count }, async () => {
    const permit = await limiter.acquire();
    expect(permit).toEqual({ granted: true });
    times.push(performance.now() - startedAt);
  });
  await vi.runAllTimersAsync();
  await Promise.all(requests);
  return times;
};

describe('token buckets', () => {
  it.each<[string, readonly [TokenBucket, ...TokenBucket[]], readonly number[]]>([
    ['one at a time', [{ burst: 1, intervalMs: 500 }], [0, 500, 1_000, 1_500, 2_000]],
    ['a burst, then the steady rate', [{ burst: 3, intervalMs: 500 }], [0, 0, 0, 500, 1_000]],
    [
      'the stricter of two limits at every moment',
      [
        { burst: 2, intervalMs: 100 },
        { burst: 4, intervalMs: 1_000 },
      ],
      [0, 0, 100, 200, 1_000],
    ],
  ])('grant %s', async (_case, buckets, expected) => {
    expect(await grantTimes(createLimiter(buckets), expected.length)).toEqual(expected);
  });

  it('refill while idle, but never above the burst', async () => {
    const limiter = createLimiter([{ burst: 2, intervalMs: 1_000 }]);
    await grantTimes(limiter, 2);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(await grantTimes(limiter, 2)).toEqual([0, 1_000]);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(await grantTimes(limiter, 3)).toEqual([0, 0, 1_000]);
  });
});

describe('pause', () => {
  it('refuses at once until it is over', async () => {
    const limiter = createLimiter([{ burst: 5, intervalMs: 100 }]);
    limiter.pauseFor(3_000);

    expect(await limiter.acquire()).toEqual({ granted: false, retryAfterMs: 3_000 });
    await vi.advanceTimersByTimeAsync(2_999);
    expect(await limiter.acquire()).toEqual({ granted: false, retryAfterMs: 1 });
    await vi.advanceTimersByTimeAsync(1);
    expect(await limiter.acquire()).toEqual({ granted: true });
  });

  it('is not shortened by a later, shorter one', async () => {
    const limiter = createLimiter([{ burst: 5, intervalMs: 100 }]);
    limiter.pauseFor(3_000);
    limiter.pauseFor(1_000);

    expect(await limiter.acquire()).toEqual({ granted: false, retryAfterMs: 3_000 });
  });

  it('also refuses a caller that is already waiting for a token', async () => {
    const limiter = createLimiter([{ burst: 1, intervalMs: 1_000 }]);
    await limiter.acquire();
    const waiting = limiter.acquire();
    limiter.pauseFor(5_000);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(await waiting).toEqual({ granted: false, retryAfterMs: 4_000 });
  });
});

describe('abort', () => {
  it('ends the wait without using up a token', async () => {
    const limiter = createLimiter([{ burst: 1, intervalMs: 1_000 }]);
    await limiter.acquire();
    const controller = new AbortController();
    const aborted = expect(limiter.acquire(controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });

    controller.abort();
    await aborted;

    expect(await grantTimes(limiter, 1)).toEqual([1_000]);
  });

  it('rejects an already aborted caller although a token is free', async () => {
    const limiter = createLimiter([{ burst: 1, intervalMs: 1_000 }]);

    await expect(limiter.acquire(AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(await limiter.acquire()).toEqual({ granted: true });
  });
});
