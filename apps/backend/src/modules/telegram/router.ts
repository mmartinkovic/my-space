import { assertNever, parseTelegramMessage, TELEGRAM_COMMANDS } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import type { Transaction } from '../../db/client.ts';
import { describeIntegrationError } from '../../integrations/http/fetch-json.ts';
import type { TelegramClient } from '../../integrations/telegram/client.ts';
import { tgHtml } from '../../integrations/telegram/html.ts';
import type { LocaleReader } from '../settings/locale.ts';
import { listUpcomingDeadlines } from './commands/deadlines.ts';
import { captureNote } from './commands/note.ts';
import type { Reply } from './commands/reply.ts';
import type { TelegramUpdateHandler } from './update.ts';

export type TelegramRouterOptions = {
  readonly client: Pick<TelegramClient, 'sendMessage'>;
  /** `TELEGRAM_ALLOWED_CHAT_ID`, the only chat the bot answers. */
  readonly chatId: number;
  /** Replies are written in the language of `app_settings.locale`. */
  readonly readLocale: LocaleReader;
  readonly clock: () => Date;
};

/** `/help` and `/start`: every command of the catalogue with its aliases and description. */
const commandList: Reply = ({ dictionary }) => {
  const lines = TELEGRAM_COMMANDS.map(
    ({ name, aliases }) =>
      `${[name, ...aliases].map((spelling) => `/${spelling}`).join(', ')} – ${dictionary.telegram.commands[name]}`,
  );
  return tgHtml`<b>${dictionary.telegram.commandList}</b>\n${lines.join('\n')}`;
};

type MessageInput = {
  readonly text: string;
  readonly sentAt: Date;
  readonly now: Date;
  readonly tx: Transaction;
};

/** Executes a message; `undefined` = no reply. */
const execute = async ({ text, sentAt, now, tx }: MessageInput): Promise<Reply | undefined> => {
  const message = parseTelegramMessage(text);
  switch (message.kind) {
    case 'command':
      switch (message.command) {
        case 'note':
          return captureNote({ text: message.argumentText, sentAt, tx });
        case 'deadlines':
          return listUpcomingDeadlines({ tx, now });
        case 'start':
        case 'help':
          return commandList;
        default:
          return assertNever(message.command);
      }
    case 'unknown-command':
      return ({ dictionary }) =>
        tgHtml`${dictionary.telegram.unknownCommand({ name: message.name })}`;
    case 'text':
      return captureNote({ text: message.text, sentAt, tx });
    case 'empty':
      return undefined;
    default:
      return assertNever(message);
  }
};

/**
 * Handles the updates of the owner's chat (features/telegram-bot.md "Commands"). A command writes
 * in the transaction that records its update; the reply is sent after the commit, and a failed
 * send is thrown for the webhook route to log while the update stays processed.
 */
export const createTelegramRouter = ({
  client,
  chatId,
  readLocale,
  clock,
}: TelegramRouterOptions): TelegramUpdateHandler => {
  const send = (reply: Reply) => async () => {
    const locale = await readLocale();
    const result = await client.sendMessage({
      chatId,
      text: reply({ locale, dictionary: getDictionary(locale) }),
    });
    if (!result.ok) {
      throw new Error(`Telegram reply not sent: ${describeIntegrationError(result.error)}`);
    }
  };

  return async ({ update, tx }) => {
    switch (update.kind) {
      case 'message': {
        // Photos, stickers and other messages without text get no reply.
        if (update.text === null) {
          return undefined;
        }
        const { text, sentAt } = update;
        const reply = await execute({ text, sentAt, now: clock(), tx });
        return reply === undefined ? undefined : send(reply);
      }
      // Buttons arrive with P3-08d and P5-05.
      case 'callback':
        return undefined;
      default:
        return assertNever(update);
    }
  };
};
