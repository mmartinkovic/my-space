import { getDictionary } from '@projectu/core-i18n';
import { localeSchema, type Locale } from '@projectu/core-schemas';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { botApiErrorReply, startFakeBotApi } from '../../../test/bot-api.ts';
import { createFetchJson } from '../../integrations/http/fetch-json.ts';
import { createTelegramClient } from '../../integrations/telegram/client.ts';
import {
  botMenuCommands,
  findLastPrivateChat,
  requireBotToken,
  requireWebhookSecret,
  setTelegramWebhook,
} from './setup.ts';

const token = '123456:test-Token_value';
const secret = 'f0e1d2c3'.repeat(8);
const ownerId = 987_654_321;
const strangerId = 111_222_333;
const appOrigin = 'https://app.example.com';

const trueReply = { status: 200, body: { ok: true, result: true } };
const updatesReply = (updates: readonly object[]) => ({
  status: 200,
  body: { ok: true, result: updates },
});
const message = ({
  updateId,
  chatId = ownerId,
  type = 'private',
  date = 1_772_366_400,
}: {
  readonly updateId: number;
  readonly chatId?: number;
  readonly type?: string;
  readonly date?: number;
}) => ({ update_id: updateId, message: { message_id: 1, chat: { id: chatId, type }, date } });

const botApi = await startFakeBotApi(trueReply);
const client = createTelegramClient({
  fetchJson: createFetchJson({
    status: { recordSuccess: () => Promise.resolve(), recordFailure: () => Promise.resolve() },
    log: { info: () => undefined, warn: () => undefined, error: () => undefined },
    clock: () => new Date('2026-03-01T12:00:00Z'),
  }),
  token,
  apiUrl: botApi.url,
  limiter: { acquire: () => Promise.resolve({ granted: true }), pauseFor: () => undefined },
});

beforeEach(() => {
  botApi.reset();
});
afterAll(() => botApi.stop());

/** The message of the rejection with those of its causes, as the CLI prints them. */
const failureOf = async (run: Promise<unknown>): Promise<string> => {
  try {
    await run;
  } catch (error: unknown) {
    const messages: string[] = [];
    for (let current = error; current instanceof Error; current = current.cause) {
      messages.push(current.message);
    }
    return messages.join(' / ');
  }
  throw new Error('expected a rejection');
};

describe('missing variables', () => {
  const telegramWebhook = { secret, allowedChatId: ownerId };

  it('names the missing bot token', () => {
    expect(() => requireBotToken({ telegramBotToken: undefined })).toThrow(
      'TELEGRAM_BOT_TOKEN is not set',
    );
    expect(requireBotToken({ telegramBotToken: token })).toBe(token);
  });

  it.each([
    [
      'the chat id',
      { telegramAllowedChatId: undefined, telegramWebhook: undefined },
      'TELEGRAM_ALLOWED_CHAT_ID is not set',
    ],
    [
      'the secret',
      { telegramAllowedChatId: ownerId, telegramWebhook: undefined },
      'TELEGRAM_WEBHOOK_SECRET is not set',
    ],
  ])('names %s', (_case, config, error) => {
    expect(() => requireWebhookSecret(config)).toThrow(error);
  });

  it('returns the secret when everything is set', () => {
    expect(requireWebhookSecret({ telegramAllowedChatId: ownerId, telegramWebhook })).toBe(secret);
  });
});

describe('findLastPrivateChat', () => {
  it('prints the id of the last private chat as an .env line', async () => {
    botApi.replyWith(
      updatesReply([
        message({ updateId: 1 }),
        message({ updateId: 2, date: 1_772_366_460 }),
        message({ updateId: 3, chatId: -100_200, type: 'group' }),
        { update_id: 4, my_chat_member: {} },
      ]),
    );

    const output = await findLastPrivateChat(client);

    expect(output).toContain(`\nTELEGRAM_ALLOWED_CHAT_ID=${String(ownerId)}\n`);
    expect(output).toContain('2026-03-01T12:01:00.000Z');
    expect(output).not.toContain('Other private chats');
    expect(output).not.toContain(token);
    expect(botApi.received).toEqual([{ path: `/bot${token}/getUpdates`, body: { offset: -100 } }]);
  });

  it('warns when other private chats wrote to the bot too', async () => {
    botApi.replyWith(
      updatesReply([message({ updateId: 1, chatId: strangerId }), message({ updateId: 2 })]),
    );

    const output = await findLastPrivateChat(client);

    expect(output).toContain(`TELEGRAM_ALLOWED_CHAT_ID=${String(ownerId)}`);
    expect(output).toContain('Other private chats wrote to the bot too');
  });

  it.each([
    ['no update', []],
    ['only a group', [message({ updateId: 1, chatId: -100_200, type: 'supergroup' })]],
  ])('says what to do with %s waiting', async (_case, updates) => {
    botApi.replyWith(updatesReply(updates));

    const output = await findLastPrivateChat(client);

    expect(output).toContain('Send /start to the bot');
    expect(output).not.toContain('TELEGRAM_ALLOWED_CHAT_ID');
  });

  it('says what to do when a webhook is already set', async () => {
    botApi.replyWith(
      botApiErrorReply({
        status: 409,
        description:
          "Conflict: can't use getUpdates method while webhook is active; use deleteWebhook to delete the webhook first",
      }),
    );

    expect(await findLastPrivateChat(client)).toContain('a webhook is already set');
  });

  it('fails with the reason of Telegram and without the token', async () => {
    botApi.replyWith(botApiErrorReply({ status: 401, description: 'Unauthorized' }));

    const failure = await failureOf(findLastPrivateChat(client));

    expect(failure).toBe('Telegram getUpdates failed: Unexpected HTTP status 401: Unauthorized');
  });

  it('fails without the token when Telegram cannot be reached', async () => {
    const stopped = await startFakeBotApi(trueReply);
    await stopped.stop();
    const unreachable = createTelegramClient({
      fetchJson: createFetchJson({
        status: { recordSuccess: () => Promise.resolve(), recordFailure: () => Promise.resolve() },
        log: { info: () => undefined, warn: () => undefined, error: () => undefined },
        clock: () => new Date('2026-03-01T12:00:00Z'),
      }),
      token,
      apiUrl: stopped.url,
    });

    const failure = await failureOf(findLastPrivateChat(unreachable));

    expect(failure).toContain('Telegram getUpdates failed: Connection failed');
    expect(failure).not.toContain(token);
  });
});

describe('setTelegramWebhook', () => {
  const run = ({
    origin = appOrigin,
    locale = 'sk',
    telegram = client,
  }: {
    readonly origin?: string;
    readonly locale?: Locale;
    readonly telegram?: Parameters<typeof setTelegramWebhook>[0]['client'];
  } = {}) =>
    setTelegramWebhook({
      client: telegram,
      appOrigin: origin,
      secret,
      readLocale: () => Promise.resolve(locale),
    });

  it.each<[Locale, Record<'note' | 'deadlines' | 'start' | 'help', string>]>([
    [
      'sk',
      {
        note: 'Uloží text do schránky; stačí aj správa bez príkazu',
        deadlines: 'Ukáže otvorené termíny na najbližších 14 dní',
        start: 'Spustí bota a ukáže zoznam príkazov',
        help: 'Ukáže zoznam príkazov',
      },
    ],
    [
      'en',
      {
        note: 'Saves the text to the inbox; a message without a command works too',
        deadlines: 'Shows the open deadlines of the next 14 days',
        start: 'Starts the bot and shows the command list',
        help: 'Shows the command list',
      },
    ],
  ])('registers the webhook and the command menu in %s', async (locale, descriptions) => {
    const output = await run({ locale });

    expect(botApi.received).toEqual([
      {
        path: `/bot${token}/setWebhook`,
        body: {
          url: 'https://app.example.com/api/telegram/webhook',
          secret_token: secret,
          allowed_updates: ['message', 'callback_query'],
          drop_pending_updates: true,
        },
      },
      {
        path: `/bot${token}/setMyCommands`,
        body: {
          commands: [
            { command: 'note', description: descriptions.note },
            { command: 'deadlines', description: descriptions.deadlines },
            { command: 'start', description: descriptions.start },
            { command: 'help', description: descriptions.help },
          ],
        },
      },
    ]);
    expect(output).toContain('Webhook set: https://app.example.com/api/telegram/webhook');
    expect(output).not.toContain(token);
    expect(output).not.toContain(secret);
  });

  it('refuses an origin that is not https before any call', async () => {
    expect(await failureOf(run({ origin: 'http://localhost:3000' }))).toContain(
      'APP_ORIGIN must be an https origin',
    );
    expect(botApi.received).toEqual([]);
  });

  it('stops at a refused webhook and names the reason without the token or the secret', async () => {
    botApi.replyWith(
      botApiErrorReply({
        status: 400,
        description: 'Bad Request: bad webhook: Failed to resolve host',
      }),
    );

    const failure = await failureOf(run());

    expect(failure).toBe(
      'Telegram setWebhook failed: Unexpected HTTP status 400: Bad Request: bad webhook: Failed to resolve host',
    );
    expect(botApi.received).toHaveLength(1);
  });

  it('says that the webhook is set when only the command menu fails', async () => {
    const failure = await failureOf(
      run({
        telegram: {
          setWebhook: client.setWebhook,
          setMyCommands: () =>
            Promise.resolve({ ok: false, error: { kind: 'timeout', timeoutMs: 10_000 } }),
        },
      }),
    );

    expect(failure).toBe(
      'The webhook is set, but the command menu is not; run the command again / Telegram setMyCommands failed: No complete response within 10000 ms',
    );
  });
});

it.each(localeSchema.options)(
  'keeps the command menu within the Bot API limits in %s',
  (locale) => {
    const commands = botMenuCommands(getDictionary(locale));

    expect(commands.length).toBeLessThanOrEqual(100);
    for (const { command, description } of commands) {
      expect(command).toMatch(/^[a-z0-9_]{1,32}$/);
      expect(description.length).toBeGreaterThan(0);
      expect(description.length).toBeLessThanOrEqual(256);
    }
  },
);
