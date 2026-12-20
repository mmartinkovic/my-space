import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { inspect } from 'node:util';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createFetchJson } from '../http/fetch-json.ts';
import { createLimiter } from '../http/limiter.ts';
import { createTelegramClient, type TelegramClient } from './client.ts';
import { tgHtml } from './html.ts';

type Handler = (response: ServerResponse) => void;
type ReceivedRequest = {
  readonly method: string | undefined;
  readonly path: string | undefined;
  readonly contentType: string | undefined;
  readonly body: unknown;
};

const token = '123456:test-Token_value';
const chatId = 987_654_321;

const reply =
  (status: number, body: unknown): Handler =>
  (response) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };
const sentMessage = (messageId: number) =>
  reply(200, {
    ok: true,
    result: {
      message_id: messageId,
      from: { id: 123_456, is_bot: true, first_name: 'Dashboard' },
      chat: { id: chatId, type: 'private', first_name: 'Owner' },
      date: 1_772_366_400,
      text: 'Exam <Networks>',
    },
  });

let handler: Handler = sentMessage(42);
const received: ReceivedRequest[] = [];
const server = createServer((request: IncomingMessage, response) => {
  let body = '';
  request.setEncoding('utf8');
  request.on('data', (chunk: string) => {
    body += chunk;
  });
  request.on('end', () => {
    received.push({
      method: request.method,
      path: request.url,
      contentType: request.headers['content-type'],
      body: body === '' ? undefined : JSON.parse(body),
    });
    handler(response);
  });
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('fake Bot API has no TCP address');
}
const apiUrl = new URL(`http://127.0.0.1:${String(address.port)}`);

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const recorded: string[] = [];
const logged: object[] = [];
const record = (fields: object) => logged.push(fields);
let client: TelegramClient;

beforeEach(() => {
  handler = sentMessage(42);
  received.length = 0;
  recorded.length = 0;
  logged.length = 0;
  client = createTelegramClient({
    fetchJson: createFetchJson({
      status: {
        recordSuccess: (source) => {
          recorded.push(`${source}: ok`);
          return Promise.resolve();
        },
        recordFailure: (source, error) => {
          recorded.push(`${source}: ${error}`);
          return Promise.resolve();
        },
      },
      log: { info: record, warn: record, error: record },
      clock: () => new Date('2026-03-01T12:00:00Z'),
    }),
    token,
    apiUrl,
    limiter: createLimiter([{ burst: 10, intervalMs: 1 }]),
  });
});

describe('getWebhookInfo', () => {
  it.each([
    [
      'a webhook with a failed delivery',
      {
        url: 'https://app.example.test/api/telegram/webhook',
        has_custom_certificate: false,
        pending_update_count: 3,
        last_error_date: 1_772_366_400,
        last_error_message: 'Wrong response from the webhook: 502 Bad Gateway',
        max_connections: 40,
        ip_address: '192.0.2.1',
        allowed_updates: ['message', 'callback_query'],
      },
      {
        url: 'https://app.example.test/api/telegram/webhook',
        pendingUpdateCount: 3,
        lastError: {
          at: new Date('2026-03-01T12:00:00Z'),
          message: 'Wrong response from the webhook: 502 Bad Gateway',
        },
      },
    ],
    [
      'no webhook',
      { url: '', has_custom_certificate: false, pending_update_count: 0 },
      { url: null, pendingUpdateCount: 0, lastError: null },
    ],
  ])('reads %s', async (_case, webhookInfo, expected) => {
    handler = reply(200, { ok: true, result: webhookInfo });

    const result = await client.getWebhookInfo({});

    expect(result).toEqual({ ok: true, data: expected });
    expect(received).toEqual([
      {
        method: 'POST',
        path: `/bot${token}/getWebhookInfo`,
        contentType: 'application/json',
        body: {},
      },
    ]);
  });

  it('gives up after the given time', async () => {
    handler = () => undefined;

    const result = await client.getWebhookInfo({ timeoutMs: 50 });

    expect(result).toEqual({ ok: false, error: { kind: 'timeout', timeoutMs: 50 } });
  });
});

describe('sendMessage', () => {
  it('posts escaped HTML to the chat and returns the message id', async () => {
    const result = await client.sendMessage({
      chatId,
      text: tgHtml`<b>${'Exam <Networks> & more'}</b>`,
    });

    expect(result).toEqual({ ok: true, data: { messageId: 42, chatId } });
    expect(received).toEqual([
      {
        method: 'POST',
        path: `/bot${token}/sendMessage`,
        contentType: 'application/json',
        body: {
          chat_id: chatId,
          text: '<b>Exam &lt;Networks&gt; &amp; more</b>',
          parse_mode: 'HTML',
        },
      },
    ]);
    expect(recorded).toEqual(['telegram: ok']);
  });

  it('sends an inline keyboard', async () => {
    await client.sendMessage({
      chatId,
      text: tgHtml`Save?`,
      keyboard: [
        [
          { text: 'Yes', callbackData: 'save:1' },
          { text: 'No', callbackData: 'discard:1' },
        ],
      ],
    });

    expect(received[0]?.body).toMatchObject({
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'Yes', callback_data: 'save:1' },
            { text: 'No', callback_data: 'discard:1' },
          ],
        ],
      },
    });
  });
});

describe('editMessageText', () => {
  it('replaces the text of a sent message', async () => {
    handler = sentMessage(7);

    const result = await client.editMessageText({
      chatId,
      messageId: 7,
      text: tgHtml`<s>${'Exam'}</s> done`,
    });

    expect(result).toEqual({ ok: true, data: { messageId: 7, chatId } });
    expect(received).toMatchObject([
      {
        path: `/bot${token}/editMessageText`,
        body: { chat_id: chatId, message_id: 7, text: '<s>Exam</s> done', parse_mode: 'HTML' },
      },
    ]);
  });
});

describe('answerCallbackQuery', () => {
  it.each<[string, string | undefined, object]>([
    ['with a notification', 'Saved', { callback_query_id: 'query-1', text: 'Saved' }],
    ['without a notification', undefined, { callback_query_id: 'query-1' }],
  ])('answers %s', async (_case, text, body) => {
    handler = reply(200, { ok: true, result: true });

    const result = await client.answerCallbackQuery({
      callbackQueryId: 'query-1',
      ...(text !== undefined && { text }),
    });

    expect(result).toEqual({ ok: true, data: null });
    expect(received).toEqual([
      {
        method: 'POST',
        path: `/bot${token}/answerCallbackQuery`,
        contentType: 'application/json',
        body,
      },
    ]);
  });
});

describe('getUpdates', () => {
  it('returns the newest waiting updates, with null for those without a message', async () => {
    handler = reply(200, {
      ok: true,
      result: [
        {
          update_id: 10,
          message: {
            message_id: 1,
            from: { id: chatId, is_bot: false, first_name: 'Owner' },
            chat: { id: chatId, type: 'private', first_name: 'Owner' },
            date: 1_772_366_400,
            text: '/start',
          },
        },
        { update_id: 11, my_chat_member: { chat: { id: chatId, type: 'private' } } },
      ],
    });

    const result = await client.getUpdates({ offset: -100 });

    expect(result).toEqual({
      ok: true,
      data: [
        {
          updateId: 10,
          message: { chatId, chatType: 'private', sentAt: new Date('2026-03-01T12:00:00Z') },
        },
        { updateId: 11, message: null },
      ],
    });
    expect(received).toEqual([
      {
        method: 'POST',
        path: `/bot${token}/getUpdates`,
        contentType: 'application/json',
        body: { offset: -100 },
      },
    ]);
  });
});

describe('setWebhook', () => {
  it('registers the URL with the secret and the update types', async () => {
    handler = reply(200, { ok: true, result: true, description: 'Webhook was set' });

    const result = await client.setWebhook({
      url: new URL('https://app.example.com/api/telegram/webhook'),
      secretToken: 'secret_token-1',
      allowedUpdates: ['message'],
      dropPendingUpdates: true,
    });

    expect(result).toEqual({ ok: true, data: null });
    expect(received).toEqual([
      {
        method: 'POST',
        path: `/bot${token}/setWebhook`,
        contentType: 'application/json',
        body: {
          url: 'https://app.example.com/api/telegram/webhook',
          secret_token: 'secret_token-1',
          allowed_updates: ['message'],
          drop_pending_updates: true,
        },
      },
    ]);
  });
});

describe('setMyCommands', () => {
  it('sets the command menu', async () => {
    handler = reply(200, { ok: true, result: true });
    const commands = [{ command: 'help', description: 'Shows the command list' }];

    const result = await client.setMyCommands({ commands });

    expect(result).toEqual({ ok: true, data: null });
    expect(received).toEqual([
      {
        method: 'POST',
        path: `/bot${token}/setMyCommands`,
        contentType: 'application/json',
        body: { commands },
      },
    ]);
  });
});

describe('failures', () => {
  it('pauses for retry_after from the body of a 429 and sends nothing meanwhile', async () => {
    handler = reply(429, {
      ok: false,
      error_code: 429,
      description: 'Too Many Requests: retry after 5',
      parameters: { retry_after: 5 },
    });

    const first = await client.sendMessage({ chatId, text: tgHtml`one` });
    const second = await client.sendMessage({ chatId, text: tgHtml`two` });

    expect(first).toEqual({ ok: false, error: { kind: 'rate-limited', retryAfterMs: 5_000 } });
    expect(second).toMatchObject({ ok: false, error: { kind: 'rate-limited' } });
    expect(received).toHaveLength(1);
    expect(recorded).toEqual(['telegram: Rate limited, retry in 5 s']);
  });

  it('reports an error status with the description and never exposes the token', async () => {
    const error = {
      ok: false,
      error_code: 400,
      description: 'Bad Request: message is not modified',
    };
    handler = reply(400, error);

    const result = await client.editMessageText({ chatId, messageId: 7, text: tgHtml`same` });

    expect(result).toEqual({
      ok: false,
      error: { kind: 'http-status', status: 400, bodySample: JSON.stringify(error) },
    });
    expect(inspect([result, logged, recorded], { depth: null })).not.toContain(token);
  });

  it('reports a successful response with an unexpected result as invalid', async () => {
    handler = reply(200, { ok: true, result: true });

    const result = await client.sendMessage({ chatId, text: tgHtml`hi` });

    expect(result).toMatchObject({
      ok: false,
      error: {
        kind: 'invalid-response',
        reason: 'result: Invalid input: expected object, received boolean',
      },
    });
  });
});

it.each([
  ['an empty token', ''],
  ['a token with a path', '123:abc/../getMe'],
  ['a token with a query', '123:abc?x=1'],
  ['a token without the bot id', 'abc'],
])('refuses %s', (_case, invalid) => {
  expect(() =>
    createTelegramClient({
      fetchJson: () => Promise.reject(new Error('not called')),
      token: invalid,
    }),
  ).toThrow('Telegram bot token has an unexpected format');
});
