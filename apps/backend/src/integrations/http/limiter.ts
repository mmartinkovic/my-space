/**
 * A token bucket. Within any window of `w` ms it lets through at most `burst + w / intervalMs`
 * requests, so both numbers together must stay below the provider's documented limit: `burst: 8`
 * with 8 tokens per minute would allow 16 requests in one minute.
 */
export type TokenBucket = {
  /** Requests that may go out at once after a quiet period (at least 1). */
  readonly burst: number;
  /** Time after which one used token is available again. */
  readonly intervalMs: number;
};

export type LimiterPermit =
  { readonly granted: true } | { readonly granted: false; readonly retryAfterMs: number };

export type Limiter = {
  /**
   * Waits for a free token. While the source is paused it refuses at once instead of waiting: a
   * provider may ask for hours, and the job queue already knows how to retry later. Rejects only
   * when `signal` aborts the wait.
   */
  readonly acquire: (signal?: AbortSignal) => Promise<LimiterPermit>;
  /** Refuses requests for the given time, because the provider asked for it. */
  readonly pauseFor: (durationMs: number) => void;
};

/** Ends early when `signal` aborts; the caller checks the signal afterwards. */
const sleep = (durationMs: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, durationMs);
    signal?.addEventListener('abort', finish);
  });

/**
 * Limits the requests to one source; create one per source and share it between all its calls. A
 * source with several limits (per second and per hour) gets a bucket for each: a request needs a
 * token from all of them. The state lives in this process only.
 */
export const createLimiter = (buckets: readonly [TokenBucket, ...TokenBucket[]]): Limiter => {
  // A bucket's state is the time at which all its tokens are back. This is the same as counting
  // tokens, without fractions of a token to accumulate. `performance.now()` never jumps.
  let states = buckets.map((bucket) => ({ bucket, fullAt: 0 }));
  let pausedUntil = 0;

  const takeTokens = (now: number): void => {
    states = states.map(({ bucket, fullAt }) => ({
      bucket,
      fullAt: Math.max(fullAt, now) + bucket.intervalMs,
    }));
  };

  return {
    acquire: async (signal) => {
      for (;;) {
        signal?.throwIfAborted();
        const now = performance.now();
        if (now < pausedUntil) {
          return { granted: false, retryAfterMs: pausedUntil - now };
        }
        const readyAt = Math.max(
          ...states.map(({ bucket, fullAt }) => fullAt - (bucket.burst - 1) * bucket.intervalMs),
        );
        if (readyAt <= now) {
          takeTokens(now);
          return { granted: true };
        }
        // Checked again afterwards: another caller may have taken the token or paused the source.
        await sleep(Math.ceil(readyAt - now), signal);
      }
    },
    pauseFor: (durationMs) => {
      pausedUntil = Math.max(pausedUntil, performance.now() + durationMs);
    },
  };
};
