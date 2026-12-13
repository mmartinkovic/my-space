import { errorResponseSchema } from '@projectu/core-schemas';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTestApp } from '../../../test/app.ts';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import type { App } from '../../app.ts';
import { pushSubscription, telegramUpdate } from '../../db/schema/index.ts';
import { createTelegramUpdateRepository } from './update.repository.ts';
import type { SupportedTelegramUpdate, TelegramUpdateHandler } from './update.ts';

const database = await createTestDatabase();
const { db } = database;

const secret = 'f0e1d2c3'.repeat(8);
const ownerId = 123_456_789;
const strangerId = 987_654_321;
const now = new Date('2026-03-01T12:00:00Z');

const messageUpdate = ({
  updateId = 1,
  chatId = ownerId,
  fromId = ownerId,
  text = 'kúpiť lístky',
}: {
  readonly updateId?: number;
  readonly chatId?: number;
  readonly fromId?: number;
  readonly text?: string;
} = {}) => ({
  update_id: updateId,
  message: {
    message_id: 5,
    from: { id: fromId, is_bot: false, first_name: 'Test' },
    chat: { id: chatId, type: 'private' },
    date: now.getTime() / 1000,
    text,
  },
});

const callbackUpdate = ({ chatId = ownerId, fromId = ownerId } = {}) => ({
  update_id: 2,
  callback_query: {
    id: '42',
    from: { id: fromId, is_bot: false, first_name: 'Test' },
    message: { message_id: 5, chat: { id: chatId, type: 'private' }, date: 0 },
    data: 'watch:1',
  },
});

/** Any row a command could write; its `label` is the message text. */
const commandWrite = (label: string) => ({
  endpoint: `https://web.push.apple.com/${label}`,
  p256dh: `B${'A'.repeat(86)}`,
  auth: 'a'.repeat(22),
  label,
});

let handled: SupportedTelegramUpdate[] = [];
let logLines: string[] = [];
let app: App = buildTestApp();

const createApp = (handleUpdate: TelegramUpdateHandler) => {
  app = buildTestApp({
    logger: {
      level: 'info',
      stream: { write: (line: string) => void logLines.push(line) },
    },
    telegramWebhook: {
      secret,
      allowedChatId: ownerId,
      updates: createTelegramUpdateRepository({ db, clock: () => now }),
      handleUpdate,
    },
  });
};

beforeEach(async () => {
  await db.delete(telegramUpdate);
  await db.delete(pushSubscription);
  handled = [];
  logLines = [];
  createApp(({ update }) => {
    handled.push(update);
    return Promise.resolve(undefined);
  });
  return () => app.close();
});

afterAll(async () => {
  await database.drop();
});

/** Like Telegram: no cookie and no `Origin`. */
const deliver = (
  payload: object | string,
  headers: Readonly<Record<string, string>> = { 'x-telegram-bot-api-secret-token': secret },
) =>
  app.inject({
    method: 'POST',
    url: '/api/telegram/webhook',
    headers: { 'content-type': 'application/json', ...headers },
    payload,
  });

const storedUpdates = () => db.select().from(telegramUpdate);

const errorCodeOf = (response: LightMyRequestResponse) =>
  errorResponseSchema.parse(response.json()).error.code;

describe('webhook secret', () => {
  it.each<[string, Readonly<Record<string, string>>]>([
    ['a missing', {}],
    ['an empty', { 'x-telegram-bot-api-secret-token': '' }],
    ['a wrong', { 'x-telegram-bot-api-secret-token': 'a'.repeat(secret.length) }],
    ['a shortened', { 'x-telegram-bot-api-secret-token': secret.slice(0, -1) }],
    ['an extended', { 'x-telegram-bot-api-secret-token': `${secret}a` }],
  ])('answers %s secret with 401 and stores nothing', async (_case, headers) => {
    const response = await deliver(messageUpdate(), headers);

    expect(response.statusCode).toBe(401);
    expect(errorCodeOf(response)).toBe('unauthorized');
    expect(handled).toEqual([]);
    expect(await storedUpdates()).toEqual([]);
  });

  it('is checked before the body is parsed', async () => {
    expect((await deliver('{"broken":', {})).statusCode).toBe(401);
  });

  it('cannot be guessed faster than 60 attempts a minute', async () => {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      expect((await deliver(messageUpdate(), {})).statusCode).toBe(401);
    }
    expect((await deliver(messageUpdate(), {})).statusCode).toBe(429);
  });
});

describe('chat allowlist', () => {
  it.each([
    ['a message from a foreign chat', messageUpdate({ chatId: strangerId, fromId: strangerId })],
    ['a message of someone else in the chat', messageUpdate({ fromId: strangerId })],
    ['a message of the owner in another chat', messageUpdate({ chatId: -100_123 })],
    ['a button press in a foreign chat', callbackUpdate({ chatId: strangerId })],
    ['a button press of someone else', callbackUpdate({ fromId: strangerId })],
  ])('ignores %s and stores nothing', async (_case, update) => {
    const response = await deliver(update);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
    expect(handled).toEqual([]);
    expect(await storedUpdates()).toEqual([]);
  });

  it('logs a warning with a counter but neither the text nor the secret', async () => {
    const foreign = messageUpdate({ chatId: strangerId, text: 'private words' });
    await deliver(foreign);
    await deliver(foreign);

    const log = logLines.join('');
    expect(log).toContain('"foreignUpdates":2');
    expect(log).not.toContain('private words');
    expect(log).not.toContain(secret);
  });
});

describe('processing', () => {
  it('hands a message of the owner to the handler and records the update', async () => {
    const response = await deliver(messageUpdate({ updateId: 41 }));

    expect(response.statusCode).toBe(200);
    expect(handled).toEqual([
      {
        kind: 'message',
        updateId: 41,
        chatId: ownerId,
        fromId: ownerId,
        text: 'kúpiť lístky',
        sentAt: now,
      },
    ]);
    expect(await storedUpdates()).toEqual([{ updateId: 41, receivedAt: now }]);
  });

  it('hands a button press of the owner to the handler', async () => {
    expect((await deliver(callbackUpdate())).statusCode).toBe(200);
    expect(handled).toMatchObject([{ kind: 'callback', callbackQueryId: '42', data: 'watch:1' }]);
  });

  it('processes an update delivered twice only once', async () => {
    const first = await deliver(messageUpdate());
    const second = await deliver(messageUpdate());

    expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
    expect(handled).toHaveLength(1);
    expect(await storedUpdates()).toHaveLength(1);
  });

  it('processes concurrent deliveries of one update only once', async () => {
    const responses = await Promise.all([1, 2, 3, 4].map(() => deliver(messageUpdate())));

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([200, 200, 200, 200]);
    expect(handled).toHaveLength(1);
  });

  it('acknowledges an unsupported update without storing it', async () => {
    const { message } = messageUpdate();
    const response = await deliver({ update_id: 3, edited_message: message });

    expect(response.statusCode).toBe(200);
    expect(handled).toEqual([]);
    expect(await storedUpdates()).toEqual([]);
  });

  it('answers a body that is no update with 400', async () => {
    const response = await deliver({ message: {} });
    expect(response.statusCode).toBe(400);
    expect(errorCodeOf(response)).toBe('validation');
  });

  it('rolls back the writes of a failed handler, so the redelivery runs again', async () => {
    let fail = true;
    createApp(async ({ update, tx }) => {
      await tx.insert(pushSubscription).values(commandWrite('note'));
      if (fail) {
        throw new Error('handler failed');
      }
      handled.push(update);
      return undefined;
    });

    expect((await deliver(messageUpdate())).statusCode).toBe(500);
    expect(await storedUpdates()).toEqual([]);
    expect(await db.select().from(pushSubscription)).toEqual([]);

    fail = false;
    expect((await deliver(messageUpdate())).statusCode).toBe(200);
    expect(handled).toHaveLength(1);
    expect(await db.select().from(pushSubscription)).toHaveLength(1);
  });

  it('sends the reply only after the commit', async () => {
    const storedWhenReplying: number[] = [];
    createApp(() =>
      Promise.resolve(async () => {
        storedWhenReplying.push((await storedUpdates()).length);
      }),
    );

    expect((await deliver(messageUpdate())).statusCode).toBe(200);
    await vi.waitFor(() => {
      expect(storedWhenReplying).toEqual([1]);
    });
  });

  it('keeps the writes and logs an error when the reply fails', async () => {
    createApp(() => Promise.resolve(() => Promise.reject(new Error('Bot API down'))));

    expect((await deliver(messageUpdate())).statusCode).toBe(200);
    await vi.waitFor(() => {
      expect(logLines.join('')).toContain('telegram reply failed');
    });
    expect(await storedUpdates()).toHaveLength(1);
  });
});

describe('telegram_update', () => {
  it('refuses a second row for the same update', async () => {
    await db.insert(telegramUpdate).values({ updateId: 9, receivedAt: now });
    await expectViolation(
      db.insert(telegramUpdate).values({ updateId: 9, receivedAt: now }),
      'telegram_update_pkey',
    );
  });

  it('refuses an update id that is not positive', async () => {
    await expectViolation(
      db.insert(telegramUpdate).values({ updateId: 0, receivedAt: now }),
      'telegram_update_id_check',
    );
  });
});
