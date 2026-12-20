import { createServer } from 'node:http';
import { errorResponseSchema } from '@projectu/core-schemas';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { botApiErrorReply, startFakeBotApi } from '../../../test/bot-api.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import type { App } from '../../app.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createLimiter } from '../../integrations/http/limiter.ts';
import { createTelegramClient } from '../../integrations/telegram/client.ts';
import type { TelegramStatusRoutesOptions } from './status.routes.ts';

const token = '1234567890:AAH-secret_part_of_the_token';
const ownUrl = `${testAppOrigin}/api/telegram/webhook`;
const foreignHost = 'other.example.test';

const webhookInfoReply = (result: {
  readonly url: string;
  readonly pending_update_count: number;
  readonly last_error_date?: number;
  readonly last_error_message?: string;
}) => ({ status: 200, body: { ok: true, result: { has_custom_certificate: false, ...result } } });

const botApi = await startFakeBotApi(webhookInfoReply({ url: ownUrl, pending_update_count: 0 }));

/** Accepts requests and never answers them. */
const silentServer = createServer(() => undefined);
await new Promise<void>((resolve) => {
  silentServer.listen(0, '127.0.0.1', resolve);
});
const silentAddress = silentServer.address();
if (silentAddress === null || typeof silentAddress === 'string') {
  throw new Error('silent server has no TCP address');
}
const silentUrl = new URL(`http://127.0.0.1:${String(silentAddress.port)}`);

let logLines: string[] = [];
let app: App;
let cookie = '';

const createClient = (apiUrl: URL) => {
  const record = (fields: object, message: string) =>
    void logLines.push(message, JSON.stringify(fields));
  return createTelegramClient({
    fetchJson: createFetchJson({
      status: { recordSuccess: () => Promise.resolve(), recordFailure: () => Promise.resolve() },
      log: { info: record, warn: record, error: record },
      clock: () => new Date('2026-12-20T12:00:00Z'),
    }),
    token,
    apiUrl,
    limiter: createLimiter([{ burst: 10, intervalMs: 1 }]),
  });
};

const startApp = async (options: Partial<TelegramStatusRoutesOptions> = {}) => {
  const testSessions = createTestSessions();
  app = buildTestApp({
    logger: { level: 'info', stream: { write: (line: string) => void logLines.push(line) } },
    sessions: testSessions.sessions,
    telegramStatus: { client: createClient(botApi.url), appOrigin: testAppOrigin, ...options },
  });
  cookie = await testSessions.signIn();
};

beforeEach(() => {
  botApi.reset();
  logLines = [];
  return () => app.close();
});

afterAll(async () => {
  silentServer.closeAllConnections();
  await Promise.all([botApi.stop(), new Promise((resolve) => silentServer.close(resolve))]);
});

const getStatus = async () => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/telegram/status',
    headers: { cookie },
  });
  const secretPart = token.split(':')[1] ?? token;
  expect(response.body).not.toContain(secretPart);
  expect(logLines.join('\n')).not.toContain(secretPart);
  return response;
};

describe('GET /api/telegram/status', () => {
  it.each([
    [
      'a webhook of this app without errors',
      { url: ownUrl, pending_update_count: 0 },
      { status: 'registered', pendingUpdateCount: 0, lastDeliveryError: null },
    ],
    [
      'a webhook of this app with a failed delivery',
      {
        url: ownUrl,
        pending_update_count: 3,
        last_error_date: 1_797_768_000,
        last_error_message: 'Wrong response from the webhook: 502 Bad Gateway',
      },
      {
        status: 'registered',
        pendingUpdateCount: 3,
        lastDeliveryError: {
          at: new Date(1_797_768_000_000).toISOString(),
          message: 'Wrong response from the webhook: 502 Bad Gateway',
        },
      },
    ],
    [
      'no webhook',
      { url: '', pending_update_count: 2 },
      { status: 'not-registered', pendingUpdateCount: 2 },
    ],
  ] as const)('reports %s', async (_case, webhookInfo, expected) => {
    botApi.replyWith(webhookInfoReply(webhookInfo));
    await startApp();

    const response = await getStatus();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(expected);
    expect(botApi.received).toEqual([{ path: `/bot${token}/getWebhookInfo`, body: {} }]);
  });

  it.each([
    ['another host', `https://${foreignHost}/api/telegram/webhook`],
    ['another path of this app', `${testAppOrigin}/other`],
    ['an address that cannot be read', foreignHost],
  ])('reports a webhook at %s without naming it', async (_case, url) => {
    botApi.replyWith(
      webhookInfoReply({
        url,
        pending_update_count: 1,
        last_error_date: 1_797_768_000,
        last_error_message: `Failed to resolve host ${foreignHost}`,
      }),
    );
    await startApp();

    const response = await getStatus();

    expect(response.json()).toStrictEqual({ status: 'other-url', pendingUpdateCount: 1 });
    expect(logLines.join('\n')).not.toContain(foreignHost);
  });

  it.each([
    ['a refused token', botApiErrorReply({ status: 401, description: 'Unauthorized' })],
    [
      'a request to wait',
      botApiErrorReply({ status: 429, description: 'Too Many Requests', retryAfterSeconds: 5 }),
    ],
    ['a server error', botApiErrorReply({ status: 502, description: 'Bad Gateway' })],
    ['an answer it cannot read', { status: 200, body: { ok: true, result: true } }],
  ])('reports %s as unreachable', async (_case, reply) => {
    botApi.replyWith(reply);
    await startApp();

    const response = await getStatus();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ status: 'unreachable' });
  });

  it('reports Telegram that does not answer in time as unreachable', async () => {
    await startApp({ client: createClient(silentUrl), timeoutMs: 50 });

    const response = await getStatus();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ status: 'unreachable' });
    expect(logLines.join('\n')).toContain('No complete response within 50 ms');
  });

  it('waits at most 5 s for Telegram by default', async () => {
    const timeouts: (number | undefined)[] = [];
    await startApp({
      client: {
        getWebhookInfo: ({ timeoutMs }) => {
          timeouts.push(timeoutMs);
          return Promise.resolve({ ok: false, error: { kind: 'timeout', timeoutMs: 5_000 } });
        },
      },
    });

    await getStatus();

    expect(timeouts).toEqual([5_000]);
  });

  it('reports a server without a bot without calling Telegram', async () => {
    await startApp({ client: undefined });

    const response = await getStatus();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ status: 'not-configured' });
    expect(botApi.received).toEqual([]);
  });

  it('needs a session', async () => {
    await startApp();

    const response = await app.inject({ method: 'GET', url: '/api/telegram/status' });

    expect(response.statusCode).toBe(401);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('unauthorized');
    expect(botApi.received).toEqual([]);
  });
});
