import { errorResponseSchema } from '@projectu/core-schemas';
import type { HTTPMethods, LightMyRequestResponse } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../test/app.ts';

const minuteMs = 60_000;

/** The production app plus probe routes in every rate-limit group; requests are anonymous. */
const createApp = () => {
  const app = buildTestApp();
  app.get('/api/probe', () => ({}));
  app.post('/api/auth/login/options', () => ({}));
  app.post('/api/auth/setup/options', () => ({}));
  app.post('/api/auth/recovery', () => ({}));
  app.post('/api/telegram/webhook', () => ({}));
  app.get('/ical/:feed/:token', () => ({}));
  return {
    send: (method: HTTPMethods, url: string, remoteAddress = '198.51.100.1') =>
      app.inject({ method, url, remoteAddress, headers: { origin: testAppOrigin } }),
  };
};

type App = ReturnType<typeof createApp>;

/** Sends `count` requests one after another and returns their status codes. */
const sendMany = async ({
  app,
  method,
  url,
  count,
}: {
  readonly app: App;
  readonly method: HTTPMethods;
  readonly url: string;
  readonly count: number;
}): Promise<number[]> => {
  const statuses: number[] = [];
  for (let index = 0; index < count; index += 1) {
    statuses.push((await app.send(method, url)).statusCode);
  }
  return statuses;
};

const expectRateLimited = (response: LightMyRequestResponse, retryAfterSeconds: number) => {
  expect(response.statusCode).toBe(429);
  expect(errorResponseSchema.parse(response.json())).toEqual({
    error: { code: 'rate-limited', message: 'Too many requests' },
  });
  expect(response.headers['retry-after']).toBe(String(retryAfterSeconds));
};

afterEach(() => {
  vi.useRealTimers();
});

describe('rate limits (SECURITY.md §6)', () => {
  it.each([
    ['authenticated API', 'GET', '/api/probe', 300, 60],
    ['login', 'POST', '/api/auth/login/options', 10, 60],
    ['setup', 'POST', '/api/auth/setup/options', 10, 60],
    ['recovery', 'POST', '/api/auth/recovery', 5, 3600],
    ['Telegram webhook', 'POST', '/api/telegram/webhook', 60, 60],
    ['iCal', 'GET', '/ical/sport/x', 60, 3600],
  ] as const)('%s: %s %s allows %i requests, then 429', async (_name, method, url, max, window) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const app = createApp();
    const statuses = await sendMany({ app, method, url, count: max });
    expect(statuses).not.toContain(429);
    expectRateLimited(await app.send(method, url), window);
  });

  it('runs before the session check, so anonymous floods are cut off too', async () => {
    const app = createApp();
    const statuses = await sendMany({ app, method: 'GET', url: '/api/probe', count: 300 });
    expect(new Set(statuses)).toEqual(new Set([401]));
    expect((await app.send('GET', '/api/probe')).statusCode).toBe(429);
  });

  it('counts unknown URLs towards the authenticated API budget', async () => {
    const app = createApp();
    await sendMany({ app, method: 'GET', url: '/api/nope', count: 300 });
    expect((await app.send('GET', '/api/probe')).statusCode).toBe(429);
  });

  it('shares one budget between login and setup', async () => {
    const app = createApp();
    await sendMany({ app, method: 'POST', url: '/api/auth/login/options', count: 5 });
    await sendMany({ app, method: 'POST', url: '/api/auth/setup/options', count: 5 });
    expect((await app.send('POST', '/api/auth/setup/options')).statusCode).toBe(429);
  });

  it('keeps separate budgets per group and per client IP', async () => {
    const app = createApp();
    await sendMany({ app, method: 'POST', url: '/api/auth/recovery', count: 6 });
    expect((await app.send('POST', '/api/auth/recovery')).statusCode).toBe(429);
    expect((await app.send('POST', '/api/auth/login/options')).statusCode).toBe(200);
    expect((await app.send('POST', '/api/auth/recovery', '198.51.100.2')).statusCode).toBe(200);
  });

  it('allows requests again once the window has passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const app = createApp();
    await sendMany({ app, method: 'POST', url: '/api/auth/login/options', count: 11 });
    vi.advanceTimersByTime(minuteMs);
    expect((await app.send('POST', '/api/auth/login/options')).statusCode).toBe(200);
  });

  it('caps login and setup at 50 a day, counting only requests within the minute limit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T08:00:00Z'));
    const app = createApp();
    for (let round = 0; round < 5; round += 1) {
      // 10 accepted + 5 over the minute limit, which must not use up the daily budget.
      const statuses = await sendMany({
        app,
        method: 'POST',
        url: '/api/auth/login/options',
        count: 15,
      });
      expect(statuses.filter((status) => status === 200)).toHaveLength(10);
      vi.advanceTimersByTime(minuteMs);
    }
    // The day started at the first request; 5 minutes of it have passed.
    expectRateLimited(await app.send('POST', '/api/auth/login/options'), 24 * 3600 - 5 * 60);
  });
});
