import type { Locale } from '@projectu/core-schemas';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTestApp } from '../../../test/app.ts';
import { botApiErrorReply, sentMessageReply, startFakeBotApi } from '../../../test/bot-api.ts';
import { createTestDatabase } from '../../../test/db.ts';
import type { App } from '../../app.ts';
import { appSettings, telegramUpdate } from '../../db/schema/index.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createSourceStatus } from '../../integrations/http/source-status.ts';
import { createTelegramClient } from '../../integrations/telegram/client.ts';
import { createLocaleReader } from '../settings/locale.ts';
import { createTelegramRouter } from './router.ts';
import { createTelegramUpdateRepository } from './update.repository.ts';

const database = await createTestDatabase();
const { db } = database;

const secret = 'f0e1d2c3'.repeat(8);
const botToken = '123456:test-Token_value';
const ownerId = 123_456_789;
const now = new Date('2026-03-01T12:00:00Z');
const botApi = await startFakeBotApi(sentMessageReply({ messageId: 7, chatId: ownerId }));

let logLines: string[] = [];
const record = (fields: object, text: string) => {
  logLines.push(JSON.stringify({ ...fields, text }));
};
const log = { info: record, warn: record, error: record };

/** A real client against the fake Bot API; pauses have their own tests (limiter.test.ts). */
const client = createTelegramClient({
  fetchJson: createFetchJson({
    status: createSourceStatus({
      db,
      clock: () => now,
      log,
      notifyOutage: () => Promise.resolve(),
    }),
    log,
    clock: () => now,
  }),
  token: botToken,
  apiUrl: botApi.url,
  limiter: { acquire: () => Promise.resolve({ granted: true }), pauseFor: () => undefined },
});

let app: App = buildTestApp();

const setLocale = async (locale: Locale) => {
  await db.update(appSettings).set({ locale });
};

beforeEach(async () => {
  await db.delete(telegramUpdate);
  await setLocale('sk');
  botApi.reset();
  logLines = [];
  app = buildTestApp({
    logger: { level: 'info', stream: { write: (line: string) => void logLines.push(line) } },
    telegramWebhook: {
      secret,
      allowedChatId: ownerId,
      updates: createTelegramUpdateRepository({ db, clock: () => now }),
      handleUpdate: createTelegramRouter({
        client,
        chatId: ownerId,
        readLocale: createLocaleReader(db),
      }),
    },
  });
  return () => app.close();
});

afterAll(async () => {
  await botApi.stop();
  await database.drop();
});

const message = ({
  updateId = 1,
  text,
}: {
  readonly updateId?: number;
  readonly text?: string;
}) => ({
  update_id: updateId,
  message: {
    message_id: 5,
    from: { id: ownerId, is_bot: false, first_name: 'Test' },
    chat: { id: ownerId, type: 'private' },
    date: now.getTime() / 1000,
    ...(text !== undefined && { text }),
  },
});

/** Like Telegram: the secret header, no cookie and no `Origin`. */
const deliver = async (payload: object) => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/telegram/webhook',
    headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret },
    payload,
  });
  expect(response.statusCode).toBe(200);
};

/** The reply is sent after the answer to Telegram, so it is awaited separately. */
const sentTexts = async (count: number) => {
  await vi.waitFor(() => {
    expect(botApi.received).toHaveLength(count);
  });
  return botApi.received.map(({ body }) => body);
};

const replyBody = (text: string) => ({ chat_id: ownerId, text, parse_mode: 'HTML' });

const commandListSk =
  '<b>Príkazy</b>\n/start – Spustí bota a ukáže zoznam príkazov\n/help, /pomoc – Ukáže zoznam príkazov';
const commandListEn =
  '<b>Commands</b>\n/start – Starts the bot and shows the command list\n/help, /pomoc – Shows the command list';

describe('command list', () => {
  it.each([
    { text: '/help', locale: 'sk', expected: commandListSk },
    { text: '/start', locale: 'sk', expected: commandListSk },
    { text: '/pomoc', locale: 'sk', expected: commandListSk },
    { text: '/help', locale: 'en', expected: commandListEn },
    { text: '/START@SomeBot', locale: 'en', expected: commandListEn },
  ] as const)(
    'answers $text in $locale once, to the allowed chat',
    async ({ text, locale, expected }) => {
      await setLocale(locale);
      await deliver(message({ text }));

      expect(await sentTexts(1)).toEqual([replyBody(expected)]);
      expect(botApi.received[0]?.path).toBe(`/bot${botToken}/sendMessage`);
    },
  );
});

describe('hints', () => {
  it.each([
    {
      locale: 'sk',
      expected: 'Príkaz /&lt;b&gt;x&amp;y nepoznám. Zoznam príkazov ukáže /help.',
    },
    {
      locale: 'en',
      expected: "I don't know the command /&lt;b&gt;x&amp;y. Send /help for the list.",
    },
  ] as const)('names an unknown command escaped, in $locale', async ({ locale, expected }) => {
    await setLocale(locale);
    await deliver(message({ text: '/<b>x&y now' }));

    expect(await sentTexts(1)).toEqual([replyBody(expected)]);
  });

  it('points plain text to /help', async () => {
    await deliver(message({ text: 'kúpiť lístky' }));

    expect(await sentTexts(1)).toEqual([
      replyBody('Správy bez príkazu zatiaľ nespracúvam. Zoznam príkazov ukáže /help.'),
    ]);
  });
});

describe('no reply', () => {
  it.each([
    ['a message without text', message({})],
    ['a message of whitespace', message({ text: '  \n ' })],
    [
      'a button press',
      {
        update_id: 1,
        callback_query: {
          id: '42',
          from: { id: ownerId, is_bot: false, first_name: 'Test' },
          message: { message_id: 5, chat: { id: ownerId, type: 'private' }, date: 0 },
          data: 'watch:1',
        },
      },
    ],
  ])('records %s and sends nothing', async (_case, update) => {
    await deliver(update);

    expect(await db.select().from(telegramUpdate)).toHaveLength(1);
    expect(botApi.received).toEqual([]);
  });

  it('sends nothing for a redelivered update', async () => {
    await deliver(message({ text: '/help' }));
    await sentTexts(1);

    await deliver(message({ text: '/help' }));
    expect(botApi.received).toHaveLength(1);
  });
});

describe('failed reply', () => {
  it('keeps the update recorded and logs the failure without the token', async () => {
    botApi.replyWith(
      botApiErrorReply({ status: 403, description: 'Forbidden: bot was blocked by the user' }),
    );

    await deliver(message({ text: '/help' }));
    await vi.waitFor(() => {
      expect(logLines.join('\n')).toContain('telegram reply failed');
    });

    expect(await db.select().from(telegramUpdate)).toHaveLength(1);
    expect(logLines.join('\n')).toContain('Unexpected HTTP status 403');
    expect(logLines.join('\n')).not.toContain(botToken);
  });
});
