import { errorResponseSchema } from '@projectu/core-schemas';
import type { HTTPMethods, InjectOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildTestApp, testAppOrigin } from '../../test/app.ts';
import { createTestSessions } from '../../test/sessions.ts';
import { originExemptRoutes } from './csrf-origin.ts';

const stateChangingMethods = ['POST', 'PUT', 'PATCH', 'DELETE'] as const satisfies HTTPMethods[];

/** The production app plus protected probe routes for every method and the exempt webhook. */
const createApp = async () => {
  const testSessions = createTestSessions();
  const cookie = await testSessions.signIn();
  const app = buildTestApp({ sessions: testSessions.sessions });
  app.route({ method: ['GET', ...stateChangingMethods], url: '/api/probe', handler: () => ({}) });
  app.post('/api/probe/body', { schema: { body: z.object({ name: z.string() }) } }, (request) => ({
    name: request.body.name,
  }));
  app.post('/api/telegram/webhook', () => ({ ok: true }));
  return {
    /** Sends the session cookie; tests choose the remaining headers. */
    inject: (options: InjectOptions) =>
      app.inject({ ...options, headers: { cookie, ...options.headers } }),
    anonymous: (options: InjectOptions) => app.inject(options),
  };
};

const errorCodeOf = (body: string) => errorResponseSchema.parse(JSON.parse(body)).error.code;

describe('Origin check', () => {
  it.each(stateChangingMethods)('rejects %s from a foreign origin with 403', async (method) => {
    const app = await createApp();
    const response = await app.inject({
      method,
      url: '/api/probe',
      headers: { origin: 'https://evil.example' },
    });
    expect(response.statusCode).toBe(403);
    expect(errorCodeOf(response.body)).toBe('origin-mismatch');
  });

  it.each([
    ['a missing Origin', {}],
    ['Origin null', { origin: 'null' }],
    ['another scheme', { origin: 'http://app.example.test' }],
    ['another port', { origin: 'https://app.example.test:8443' }],
    ['a trailing slash', { origin: `${testAppOrigin}/` }],
  ])('rejects a POST with %s', async (_case, headers) => {
    const app = await createApp();
    const response = await app.inject({ method: 'POST', url: '/api/probe', headers });
    expect(response.statusCode).toBe(403);
  });

  it.each(stateChangingMethods)('accepts %s from the app origin', async (method) => {
    const app = await createApp();
    const response = await app.inject({
      method,
      url: '/api/probe',
      headers: { origin: testAppOrigin },
    });
    expect(response.statusCode).toBe(200);
  });

  it.each(['GET', 'HEAD'] as const)('leaves %s requests alone', async (method) => {
    const app = await createApp();
    const response = await app.inject({
      method,
      url: '/api/probe',
      headers: { origin: 'https://evil.example' },
    });
    expect(response.statusCode).toBe(200);
  });

  it('runs before the session check', async () => {
    const app = await createApp();
    const response = await app.anonymous({
      method: 'POST',
      url: '/api/probe',
      headers: { origin: 'https://evil.example' },
    });
    expect(response.statusCode).toBe(403);
  });

  it('exempts only the Telegram webhook', async () => {
    expect(originExemptRoutes).toEqual([{ method: 'POST', url: '/api/telegram/webhook' }]);
    const app = await createApp();
    const response = await app.anonymous({
      method: 'POST',
      url: '/api/telegram/webhook',
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });
    expect(response.statusCode).toBe(200);
  });
});

describe('JSON-only bodies', () => {
  it.each([
    ['application/x-www-form-urlencoded', 'name=x'],
    [
      'multipart/form-data; boundary=x',
      '--x\r\nContent-Disposition: form-data; name="name"\r\n\r\nx\r\n--x--',
    ],
    ['text/plain', '{"name":"x"}'],
    ['text/plain', ''],
  ])('rejects %s with 415', async (contentType, payload) => {
    const app = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/probe/body',
      headers: { origin: testAppOrigin, 'content-type': contentType },
      payload,
    });
    expect(response.statusCode).toBe(415);
    expect(errorCodeOf(response.body)).toBe('unsupported-media-type');
  });

  it('rejects a body without a content type with 415', async () => {
    const app = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/probe/body',
      headers: { origin: testAppOrigin },
      payload: Buffer.from('{"name":"x"}'),
    });
    expect(response.statusCode).toBe(415);
  });

  it('accepts JSON, also with a charset', async () => {
    const app = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/probe/body',
      headers: { origin: testAppOrigin, 'content-type': 'application/json; charset=utf-8' },
      payload: '{"name":"x"}',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ name: 'x' });
  });

  it('accepts a request without a body', async () => {
    const app = await createApp();
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/probe',
      headers: { origin: testAppOrigin },
    });
    expect(response.statusCode).toBe(200);
  });
});
