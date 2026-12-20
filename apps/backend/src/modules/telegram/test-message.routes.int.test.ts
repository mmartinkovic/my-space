import { createServer } from 'node:http';
import { errorResponseSchema, telegramTestResponseSchema } from '@projectu/core-schemas';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, testAppOrigin } from '../../../test/app.ts';
import { botApiErrorReply, sentMessageReply, startFakeBotApi } from '../../../test/bot-api.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestSessions } from '../../../test/sessions.ts';
import type { App } from '../../app.ts';
import { appSettings, dataSourceStatus } from '../../db/schema/index.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createLimiter } from '../../integrations/http/limiter.ts';
import { createSourceStatus, discardSourceOutage } from '../../integrations/http/source-status.ts';
import { createTelegramClient } from '../../integrations/telegram/client.ts';
import { createLocaleReader } from '../settings/locale.ts';

const database = await createTestDatabase();
const { db } = database;

const chatId = 123_456_789;
const token = '1234567890:AAH-secret_part_of_the_token';
const botApi = await startFakeBotApi(sentMessageReply({ messageId: 42, chatId }));

/** An address where nothing listens: the port of a server that was closed again. */
const closedApiUrl = await new Promise<URL>((resolve, reject) => {
  const server = createServer();
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    server.close(() => {
      if (address === null || typeof address === 'string') {
        reject(new Error('probe server has no TCP address'));
        return;
      }
      resolve(new URL(`http://127.0.0.1:${String(address.port)}`));
    });
  });
});

const clock = () => new Date('2026-12-20T12:00:00Z');

let logLines: string[] = [];
let testSessions = createTestSessions();
let app: App = buildTestApp();
let cookie = '';

const createApp = (apiUrl: URL) => {
  const log = {
    info: (fields: object, message: string) => void logLines.push(message, JSON.stringify(fields)),
    warn: (fields: object, message: string) => void logLines.push(message, JSON.stringify(fields)),
    error: (fields: object, message: string) => void logLines.push(message, JSON.stringify(fields)),
  };
  const client = createTelegramClient({
    fetchJson: createFetchJson({
      status: createSourceStatus({ db, clock, log, notifyOutage: discardSourceOutage }),
      log,
      clock,
    }),
    token,
    apiUrl,
    limiter: createLimiter([{ burst: 10, intervalMs: 1 }]),
  });
  app = buildTestApp({
    logger: { level: 'info', stream: { write: (line: string) => void logLines.push(line) } },
    sessions: testSessions.sessions,
    telegramTestMessage: { client, chatId, readLocale: createLocaleReader(db) },
  });
};

beforeEach(async () => {
  await db.update(appSettings).set({ locale: 'sk' });
  await db.delete(dataSourceStatus);
  botApi.reset();
  logLines = [];
  testSessions = createTestSessions();
  createApp(botApi.url);
  cookie = await testSessions.signIn();
  return () => app.close();
});

afterAll(async () => {
  await botApi.stop();
  await database.drop();
});

const sendTest = (headers: Record<string, string> = { cookie, origin: testAppOrigin }) =>
  app.inject({ method: 'POST', url: '/api/telegram/test', headers });

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

const expectNoToken = (response: LightMyRequestResponse) => {
  const secretPart = token.split(':')[1] ?? token;
  expect(response.body).not.toContain(secretPart);
  expect(logLines.join('\n')).not.toContain(secretPart);
};

describe('POST /api/telegram/test', () => {
  it.each([
    ['sk', '<b>Testovacia správa</b>\nUpozornenia do tohto chatu v Telegrame prichádzajú.'],
    ['en', '<b>Test message</b>\nNotifications reach this Telegram chat.'],
  ] as const)('sends the message in the saved language (%s)', async (locale, text) => {
    await db.update(appSettings).set({ locale });

    const response = await sendTest();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ status: 'delivered' });
    expect(botApi.received).toEqual([
      {
        path: `/bot${token}/sendMessage`,
        body: { chat_id: chatId, text, parse_mode: 'HTML' },
      },
    ]);
    expectNoToken(response);
  });

  it.each([
    [401, 'Unauthorized', 'rejected'],
    [400, 'Bad Request: chat not found', 'rejected'],
    [403, 'Forbidden: bot was blocked by the user', 'rejected'],
    [429, 'Too Many Requests: retry after 5', 'rate-limited'],
    [500, 'Internal Server Error', 'unreachable'],
    [502, 'Bad Gateway', 'unreachable'],
  ] as const)('answers HTTP %i from Telegram as %s', async (status, description, reason) => {
    botApi.replyWith(
      botApiErrorReply({
        status,
        description,
        ...(status === 429 && { retryAfterSeconds: 5 }),
      }),
    );

    const response = await sendTest();

    expect(response.statusCode).toBe(200);
    expect(telegramTestResponseSchema.parse(response.json())).toStrictEqual({
      status: 'failed',
      reason,
    });
    expectNoToken(response);
  });

  it('answers during the wait after a 429 as rate-limited without calling Telegram', async () => {
    botApi.replyWith(
      botApiErrorReply({ status: 429, description: 'Too Many Requests', retryAfterSeconds: 30 }),
    );
    await sendTest();
    botApi.replyWith(sentMessageReply({ messageId: 43, chatId }));

    const response = await sendTest();

    expect(response.json()).toStrictEqual({ status: 'failed', reason: 'rate-limited' });
    expect(botApi.received).toHaveLength(1);
  });

  it('answers an answer it cannot read as unreachable', async () => {
    botApi.replyWith({ status: 200, body: { ok: true, result: 'unexpected' } });

    const response = await sendTest();

    expect(response.json()).toStrictEqual({ status: 'failed', reason: 'unreachable' });
  });

  it('answers a failed connection as unreachable', async () => {
    await app.close();
    createApp(closedApiUrl);
    cookie = await testSessions.signIn();

    const response = await sendTest();

    expect(response.json()).toStrictEqual({ status: 'failed', reason: 'unreachable' });
    expectNoToken(response);
  });

  it('records a failure of the source for the System page', async () => {
    botApi.replyWith(botApiErrorReply({ status: 500, description: 'Internal Server Error' }));

    await sendTest();

    const [status] = await db.select().from(dataSourceStatus);
    expect(status).toMatchObject({ source: 'telegram', consecutiveFailures: 1 });
  });

  it('needs a session', async () => {
    const response = await sendTest({ origin: testAppOrigin });

    expect(response.statusCode).toBe(401);
    expect(errorCodeOf(response)).toBe('unauthorized');
    expect(botApi.received).toEqual([]);
  });

  it('refuses a request of another origin', async () => {
    const response = await sendTest({ cookie, origin: 'https://evil.example.test' });

    expect(response.statusCode).toBe(403);
    expect(botApi.received).toEqual([]);
  });
});

describe('without a bot', () => {
  it('does not register the route', async () => {
    const disabledSessions = createTestSessions();
    const disabled = buildTestApp({ sessions: disabledSessions.sessions });
    const signedIn = await disabledSessions.signIn();

    try {
      const response = await disabled.inject({
        method: 'POST',
        url: '/api/telegram/test',
        headers: { cookie: signedIn, origin: testAppOrigin },
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await disabled.close();
    }
  });
});
