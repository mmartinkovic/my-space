import {
  assertNever,
  parseTelegramMessage,
  TELEGRAM_COMMANDS,
  type ParsedTelegramMessage,
} from '@projectu/core-domain';
import { getDictionary, type Dictionary } from '@projectu/core-i18n';
import { describeIntegrationError } from '../../integrations/http/fetch-json.ts';
import type { TelegramClient } from '../../integrations/telegram/client.ts';
import { tgHtml, type TelegramHtml } from '../../integrations/telegram/html.ts';
import type { LocaleReader } from '../settings/locale.ts';
import type { TelegramUpdateHandler } from './update.ts';

export type TelegramRouterOptions = {
  readonly client: Pick<TelegramClient, 'sendMessage'>;
  /** `TELEGRAM_ALLOWED_CHAT_ID`, the only chat the bot answers. */
  readonly chatId: number;
  /** Replies are written in the language of `app_settings.locale`. */
  readonly readLocale: LocaleReader;
};

/** Builds a reply in the owner's language. */
type ReplyText = (dictionary: Dictionary) => TelegramHtml;

/** `/help` and `/start`: every command of the catalogue with its aliases and description. */
const commandList: ReplyText = (dictionary) => {
  const lines = TELEGRAM_COMMANDS.map(
    ({ name, aliases }) =>
      `${[name, ...aliases].map((spelling) => `/${spelling}`).join(', ')} – ${dictionary.telegram.commands[name]}`,
  );
  return tgHtml`<b>${dictionary.telegram.commandList}</b>\n${lines.join('\n')}`;
};

const replyTo = (message: ParsedTelegramMessage): ReplyText | undefined => {
  switch (message.kind) {
    case 'command':
      switch (message.command) {
        case 'start':
        case 'help':
          return commandList;
        default:
          return assertNever(message.command);
      }
    case 'unknown-command':
      return (dictionary) => tgHtml`${dictionary.telegram.unknownCommand({ name: message.name })}`;
    // Notes from plain text arrive with P2-04.
    case 'text':
      return (dictionary) => tgHtml`${dictionary.telegram.notACommand}`;
    case 'empty':
      return undefined;
    default:
      return assertNever(message);
  }
};

/**
 * Handles the updates of the owner's chat (features/telegram-bot.md "Commands"). Commands only
 * read so far, so nothing is written in the transaction; the reply is sent after the commit, and
 * a failed send is thrown for the webhook route to log while the update stays processed.
 */
export const createTelegramRouter = ({
  client,
  chatId,
  readLocale,
}: TelegramRouterOptions): TelegramUpdateHandler => {
  const send = (reply: ReplyText) => async () => {
    const result = await client.sendMessage({
      chatId,
      text: reply(getDictionary(await readLocale())),
    });
    if (!result.ok) {
      throw new Error(`Telegram reply not sent: ${describeIntegrationError(result.error)}`);
    }
  };

  return ({ update }) => {
    switch (update.kind) {
      case 'message': {
        // Photos, stickers and other messages without text get no reply.
        const reply = update.text === null ? undefined : replyTo(parseTelegramMessage(update.text));
        return Promise.resolve(reply === undefined ? undefined : send(reply));
      }
      // Buttons arrive with P3-08d and P5-05.
      case 'callback':
        return Promise.resolve(undefined);
      default:
        return assertNever(update);
    }
  };
};
