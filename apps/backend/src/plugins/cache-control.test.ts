import { describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../test/app.ts';
import { createTestSessions } from '../../test/sessions.ts';
import { rateLimitGroups } from './rate-limit.ts';

/** The production app plus protected probe routes for each kind of answer. */
const createApp = async () => {
  const testSessions = createTestSessions();
  const cookie = await testSessions.signIn();
  const app = buildTestApp({ sessions: testSessions.sessions });
  app.get('/api/probe', () => ({ ok: true }));
  app.get('/api/probe/boom', () => {
    throw new Error('boom');
  });
  app.get('/api/probe/cached', (_request, reply) => {
    reply.header('cache-control', 'private, max-age=900');
    return { ok: true };
  });
  return { app, cookie };
};

describe('Cache-Control', () => {
  it.each([
    ['a successful answer', 'GET', '/api/probe', 200],
    ['a HEAD answer', 'HEAD', '/api/probe', 200],
    ['an unknown route', 'GET', '/api/nope', 404],
    ['an unexpected error', 'GET', '/api/probe/boom', 500],
    ['a request from a foreign origin', 'POST', '/api/probe', 403],
  ] as const)('is no-store on %s', async (_case, method, url, status) => {
    const { app, cookie } = await createApp();
    const response = await app.inject({ method, url, headers: { cookie } });
    expect(response.statusCode).toBe(status);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it.each([
    ['a public route', '/api/health/live', 200],
    ['a request without a session', '/api/probe', 401],
  ])('is no-store on %s', async (_case, url, status) => {
    const { app } = await createApp();
    const response = await app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(status);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('is no-store on a rate-limited answer', async () => {
    const { app } = await createApp();
    app.post('/api/auth/recovery', () => ({ ok: true }));
    const recovery = rateLimitGroups.find(({ name }) => name === 'recovery');
    const attempts = (recovery?.limits[0].max ?? 0) + 1;
    const send = () =>
      app.inject({
        method: 'POST',
        url: '/api/auth/recovery',
        headers: { origin: testAppOrigin },
      });
    for (let sent = 1; sent < attempts; sent += 1) {
      expect((await send()).statusCode).toBe(200);
    }
    const limited = await send();
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['cache-control']).toBe('no-store');
  });

  it('can be replaced by a route that allows caching', async () => {
    const { app, cookie } = await createApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/probe/cached',
      headers: { cookie },
    });
    expect(response.headers['cache-control']).toBe('private, max-age=900');
  });
});
