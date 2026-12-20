import { TELEGRAM_COMMANDS } from '@projectu/core-domain';
import { getDictionary, type Dictionary } from '@projectu/core-i18n';
import type { Config } from '../../config.ts';
import {
  describeIntegrationError,
  type IntegrationError,
} from '../../integrations/http/fetch-json.ts';
import type { BotCommand, TelegramClient } from '../../integrations/telegram/client.ts';
import { readTelegramErrorDescription } from '../../integrations/telegram/schemas.ts';
import type { LocaleReader } from '../settings/locale.ts';

const webhookPath = '/api/telegram/webhook';
/** The update types the webhook route handles (`telegramUpdateSchema`). */
const allowedUpdates = ['message', 'callback_query'] as const;
/** The newest updates Telegram returns in one call (DATA-SOURCES.md §6). */
const newestUpdatesOffset = -100;
/** `getUpdates` while a webhook is set, or while another program calls it (DATA-SOURCES.md §6). */
const conflictStatus = 409;

/** These operator messages are English like the rest of the CLI (`src/cli.ts`). */
const noMessageHelp =
  'No message from a private chat is waiting. Send /start to the bot in Telegram, then run telegram:whoami again.';
const conflictHelp = [
  'Telegram hands out no updates (HTTP 409), because a webhook is already set or another program reads them.',
  'With a webhook and TELEGRAM_ALLOWED_CHAT_ID in .env the bot is set up and this command is not needed.',
  'To read the chat id again, call the Bot API method deleteWebhook, send /start to the bot, run',
  'telegram:whoami, and finish with telegram:set-webhook.',
].join('\n');

export const requireBotToken = ({ telegramBotToken }: Pick<Config, 'telegramBotToken'>): string => {
  if (telegramBotToken === undefined) {
    throw new Error('TELEGRAM_BOT_TOKEN is not set (get it from @BotFather and put it into .env)');
  }
  return telegramBotToken;
};

/** The webhook also needs the chat id: without it the backend does not register the route. */
export const requireWebhookSecret = ({
  telegramAllowedChatId,
  telegramWebhook,
}: Pick<Config, 'telegramAllowedChatId' | 'telegramWebhook'>): string => {
  if (telegramAllowedChatId === undefined) {
    throw new Error('TELEGRAM_ALLOWED_CHAT_ID is not set (telegram:whoami prints it)');
  }
  if (telegramWebhook === undefined) {
    throw new Error('TELEGRAM_WEBHOOK_SECRET is not set (generate it with `openssl rand -hex 32`)');
  }
  return telegramWebhook.secret;
};

/** Names the Bot API method and Telegram's explanation; the request URL holds the token. */
const callFailed = (method: string, error: IntegrationError): Error => {
  const explanation =
    error.kind === 'http-status' ? readTelegramErrorDescription(error.bodySample) : undefined;
  const reason = [describeIntegrationError(error), explanation]
    .filter((part) => part !== undefined)
    .join(': ');
  return new Error(
    `Telegram ${method} failed: ${reason}`,
    error.kind === 'network' ? { cause: error.cause } : undefined,
  );
};

/** `telegram:whoami`: the chat id to allow, or what to do when Telegram has none to show. */
export const findLastPrivateChat = async (
  client: Pick<TelegramClient, 'getUpdates'>,
): Promise<string> => {
  const result = await client.getUpdates({ offset: newestUpdatesOffset });
  if (!result.ok) {
    if (result.error.kind === 'http-status' && result.error.status === conflictStatus) {
      return conflictHelp;
    }
    throw callFailed('getUpdates', result.error);
  }
  const messages = result.data.flatMap(({ message }) =>
    message?.chatType === 'private' ? [message] : [],
  );
  const last = messages.at(-1);
  if (last === undefined) {
    return noMessageHelp;
  }
  // Anyone can write to a bot, so the newest message may come from a stranger.
  const isOnlyChat = messages.every(({ chatId }) => chatId === last.chatId);
  return [
    `Last private chat that wrote to the bot (message sent ${last.sentAt.toISOString()}):`,
    '',
    `TELEGRAM_ALLOWED_CHAT_ID=${String(last.chatId)}`,
    '',
    ...(isOnlyChat
      ? []
      : [
          'Other private chats wrote to the bot too. Check that the time above is the time of your own',
          'message; if not, send /start again and run this command right after it.',
        ]),
    'Put the line into .env, restart the backend, then run telegram:set-webhook.',
  ].join('\n');
};

/** The bot menu shows every command once, under its name; aliases work without being listed. */
export const botMenuCommands = (dictionary: Dictionary): readonly BotCommand[] =>
  TELEGRAM_COMMANDS.map(({ name }) => ({
    command: name,
    description: dictionary.telegram.commands[name],
  }));

export type SetTelegramWebhookOptions = {
  readonly client: Pick<TelegramClient, 'setWebhook' | 'setMyCommands'>;
  readonly appOrigin: string;
  readonly secret: string;
  /** The command menu is described in the language of `app_settings.locale`. */
  readonly readLocale: LocaleReader;
};

/** `telegram:set-webhook`: registers the webhook and the command menu; safe to repeat. */
export const setTelegramWebhook = async ({
  client,
  appOrigin,
  secret,
  readLocale,
}: SetTelegramWebhookOptions): Promise<string> => {
  const url = new URL(webhookPath, appOrigin);
  if (url.protocol !== 'https:') {
    throw new Error(
      `APP_ORIGIN must be an https origin for the Telegram webhook, not ${appOrigin}`,
    );
  }
  const commands = botMenuCommands(getDictionary(await readLocale()));

  const webhook = await client.setWebhook({
    url,
    secretToken: secret,
    allowedUpdates,
    dropPendingUpdates: true,
  });
  if (!webhook.ok) {
    throw callFailed('setWebhook', webhook.error);
  }
  const menu = await client.setMyCommands({ commands });
  if (!menu.ok) {
    throw new Error('The webhook is set, but the command menu is not; run the command again', {
      cause: callFailed('setMyCommands', menu.error),
    });
  }
  return [
    `Webhook set: ${url.href}`,
    `Command menu set: ${commands.map(({ command }) => `/${command}`).join(', ')}`,
    'Messages that were waiting at Telegram are dropped. Send /help to the bot to check it.',
  ].join('\n');
};
