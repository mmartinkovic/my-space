import type { Locale } from '@projectu/core-schemas';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildTestApp } from '../../../test/app.ts';
import { botApiErrorReply, sentMessageReply, startFakeBotApi } from '../../../test/bot-api.ts';
import { createTestDatabase } from '../../../test/db.ts';
import type { App } from '../../app.ts';
import {
  appSettings,
  deadline,
  inboxItem,
  subject,
  telegramUpdate,
} from '../../db/schema/index.ts';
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
  await db.delete(inboxItem);
  await db.delete(deadline);
  await db.delete(subject);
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
        clock: () => now,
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
  sentAt = now,
}: {
  readonly updateId?: number;
  readonly text?: string;
  readonly sentAt?: Date;
}) => ({
  update_id: updateId,
  message: {
    message_id: 5,
    from: { id: ownerId, is_bot: false, first_name: 'Test' },
    chat: { id: ownerId, type: 'private' },
    date: sentAt.getTime() / 1000,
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

const commandListSk = [
  '<b>Príkazy</b>',
  '/note, /n – Uloží text do schránky; stačí aj správa bez príkazu',
  '/deadlines, /terminy – Ukáže otvorené termíny na najbližších 14 dní',
  '/start – Spustí bota a ukáže zoznam príkazov',
  '/help, /pomoc – Ukáže zoznam príkazov',
].join('\n');
const commandListEn = [
  '<b>Commands</b>',
  '/note, /n – Saves the text to the inbox; a message without a command works too',
  '/deadlines, /terminy – Shows the open deadlines of the next 14 days',
  '/start – Starts the bot and shows the command list',
  '/help, /pomoc – Shows the command list',
].join('\n');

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

describe('unknown command', () => {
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
    expect(await db.select().from(inboxItem)).toEqual([]);
  });
});

describe('notes', () => {
  const savedSk = 'Uložené do schránky.';
  const savedEn = 'Saved to the inbox.';

  it.each([
    { text: '/note kúpiť lístky', locale: 'sk', body: 'kúpiť lístky', reply: savedSk },
    { text: '/n kúpiť\nlístky', locale: 'en', body: 'kúpiť\nlístky', reply: savedEn },
    { text: ' kúpiť lístky ', locale: 'sk', body: 'kúpiť lístky', reply: savedSk },
    { text: 'kúpiť <b>lístky</b>', locale: 'en', body: 'kúpiť <b>lístky</b>', reply: savedEn },
  ] as const)('stores $text and confirms it in $locale', async ({ text, locale, body, reply }) => {
    await setLocale(locale);
    await deliver(message({ text }));

    expect(await sentTexts(1)).toEqual([replyBody(reply)]);
    expect(await db.select().from(inboxItem)).toMatchObject([
      { body, url: null, source: 'telegram', status: 'open' },
    ]);
  });

  it('stores the link of the text and the time when the message was sent', async () => {
    const sentAt = new Date('2026-03-01T09:30:00Z');
    await deliver(message({ text: '/note cvičenie https://example.com/vlsm.', sentAt }));

    expect(await db.select().from(inboxItem)).toMatchObject([
      {
        body: 'cvičenie https://example.com/vlsm.',
        url: 'https://example.com/vlsm',
        createdAt: sentAt,
      },
    ]);
  });

  it.each(['/note kúpiť lístky', 'kúpiť lístky'])(
    'stores %j once when its update is delivered again',
    async (text) => {
      await deliver(message({ text }));
      await sentTexts(1);
      await deliver(message({ text }));

      expect(await db.select().from(inboxItem)).toHaveLength(1);
      expect(botApi.received).toHaveLength(1);
    },
  );

  it('stores the same text of two messages twice', async () => {
    await deliver(message({ updateId: 1, text: 'mlieko' }));
    await deliver(message({ updateId: 2, text: 'mlieko' }));

    expect(await db.select().from(inboxItem)).toHaveLength(2);
    await sentTexts(2);
  });

  it.each([
    {
      name: '/note without a text',
      text: '/note',
      locale: 'sk',
      expected: 'Za /note napíš text, ktorý sa má uložiť, alebo ho pošli bez príkazu.',
    },
    {
      name: '/note without a text',
      text: '/n  ',
      locale: 'en',
      expected: 'Write the text to save after /note, or send it without a command.',
    },
    {
      name: 'a text over 4000 characters',
      text: 'x'.repeat(4001),
      locale: 'sk',
      expected: 'Text je príliš dlhý, nič sa neuložilo. Rozdeľ ho na viac správ.',
    },
    {
      name: 'a text over 4000 characters',
      text: `/note ${'x'.repeat(4001)}`,
      locale: 'en',
      expected: 'The text is too long, nothing was saved. Split it into several messages.',
    },
  ] as const)('explains in $locale why $name is not stored', async ({ text, locale, expected }) => {
    await setLocale(locale);
    await deliver(message({ text }));

    expect(await sentTexts(1)).toEqual([replyBody(expected)]);
    expect(await db.select().from(inboxItem)).toEqual([]);
  });
});

describe('deadlines', () => {
  /** `now` is Sunday 1 March 2026, 13:00 in Bratislava; the list ends with 15 March. */
  const storeDeadlines = async () => {
    const [math] = await db
      .insert(subject)
      .values({ code: 'M&T', name: 'Matematika', color: '#336699' })
      .returning();
    await db.insert(deadline).values([
      { title: 'Posledný deň', dueAt: new Date('2026-03-15T22:59:00Z') },
      {
        title: 'Zadanie <3>',
        dueAt: new Date('2026-03-03T16:00:00Z'),
        subjectId: math?.id ?? null,
      },
      { title: 'Zmeškané', dueAt: new Date('2026-02-27T11:00:00Z') },
      { title: 'Neskoro', dueAt: new Date('2026-03-15T23:00:00Z') },
      {
        title: 'Hotové',
        dueAt: new Date('2026-03-02T12:00:00Z'),
        status: 'done',
        completedAt: now,
      },
    ]);
  };

  it.each([
    {
      text: '/terminy',
      locale: 'sk',
      expected: [
        '<b>Termíny na najbližších 14 dní</b>',
        '• 27. 2. 2026, 12:00 (2 d po termíne) · Zmeškané',
        '• 3. 3. 2026, 17:00 (o 2 d 4 h) · [M&amp;T] Zadanie &lt;3&gt;',
        '• 15. 3. 2026, 23:59 (o 14 d 10 h) · Posledný deň',
      ],
    },
    {
      text: '/deadlines',
      locale: 'en',
      expected: [
        '<b>Deadlines of the next 14 days</b>',
        '• 27 Feb 2026, 12:00 (overdue by 2 d) · Zmeškané',
        '• 3 Mar 2026, 17:00 (in 2 d 4 h) · [M&amp;T] Zadanie &lt;3&gt;',
        '• 15 Mar 2026, 23:59 (in 14 d 10 h) · Posledný deň',
      ],
    },
  ] as const)(
    'lists the open ones up to the 14th day after $text, in $locale',
    async ({ text, locale, expected }) => {
      await setLocale(locale);
      await storeDeadlines();
      await deliver(message({ text }));

      expect(await sentTexts(1)).toEqual([replyBody(expected.join('\n'))]);
    },
  );

  it.each([
    { locale: 'sk', expected: 'Na najbližších 14 dní nemáš žiadny otvorený termín.' },
    { locale: 'en', expected: 'You have no open deadline in the next 14 days.' },
  ] as const)('says in $locale that there is none', async ({ locale, expected }) => {
    await setLocale(locale);
    await deliver(message({ text: '/deadlines' }));

    expect(await sentTexts(1)).toEqual([replyBody(expected)]);
  });

  it('counts those that do not fit into one message', async () => {
    await db.insert(deadline).values(
      Array.from({ length: 30 }, (_, index) => ({
        title: 'x'.repeat(200),
        dueAt: new Date(now.getTime() + (index + 1) * 3_600_000),
      })),
    );
    await deliver(message({ text: '/deadlines' }));

    const [body] = await sentTexts(1);
    const { text } = z.object({ text: z.string() }).parse(body);
    const lines = text.split('\n');
    const listed = lines.filter((line) => line.startsWith('• ')).length;
    expect(text.replace(/<\/?b>/g, '').length).toBeLessThanOrEqual(4096);
    expect(listed).toBeGreaterThan(10);
    expect(lines.at(-1)).toBe(`+${String(30 - listed)} ďalších`);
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

  it('keeps the note', async () => {
    botApi.replyWith(botApiErrorReply({ status: 400, description: 'Bad Request' }));

    await deliver(message({ text: 'kúpiť lístky' }));
    await vi.waitFor(() => {
      expect(logLines.join('\n')).toContain('telegram reply failed');
    });

    expect(await db.select().from(inboxItem)).toHaveLength(1);
  });
});
