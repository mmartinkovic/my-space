import { describeIntegrationError } from '../../../integrations/http/fetch-json.ts';
import type { TelegramClient } from '../../../integrations/telegram/client.ts';
import {
  telegramTextMaxLength,
  tgHtml,
  truncateText,
} from '../../../integrations/telegram/html.ts';
import type { NotificationChannel } from '../dispatcher.ts';

/** Keeps room for the body under a title that is unexpectedly long. */
const titleMaxLength = 256;
const lineBreakLength = 1;

/**
 * Telegram as a notification channel: one message to the owner's chat, the title in bold with the
 * body below. The plain texts are shortened before they are escaped, so no tag or entity is cut.
 * Why a message failed is logged by the client.
 */
export const createTelegramChannel =
  ({
    client,
    chatId,
  }: {
    readonly client: Pick<TelegramClient, 'sendMessage'>;
    /** `TELEGRAM_ALLOWED_CHAT_ID`, the only chat the bot writes to. */
    readonly chatId: number;
  }): NotificationChannel =>
  async ({ content: { telegram } }) => {
    const title = truncateText(telegram.title, titleMaxLength);
    const body = truncateText(
      telegram.body,
      telegramTextMaxLength - title.length - lineBreakLength,
    );
    const result = await client.sendMessage({
      chatId,
      text: tgHtml`<b>${title}</b>\n${body}`,
      ...(telegram.keyboard !== undefined && { keyboard: telegram.keyboard }),
    });
    return result.ok
      ? { status: 'sent', providerMessageId: String(result.data.messageId) }
      : { status: 'failed', error: describeIntegrationError(result.error) };
  };
