import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { assertNever } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import {
  telegramTestResponseSchema,
  type TelegramTestFailureReason,
  type TelegramTestResponse,
} from '@projectu/core-schemas';
import type { IntegrationError } from '../../integrations/http/fetch-json.ts';
import type { TelegramClient } from '../../integrations/telegram/client.ts';
import { tgHtml } from '../../integrations/telegram/html.ts';
import type { LocaleReader } from '../settings/locale.ts';

/**
 * Dependencies of the test message; absent without the `api` role, the bot token or the allowed
 * chat (the route then answers 404).
 */
export type TelegramTestMessageRoutesOptions = {
  readonly client: Pick<TelegramClient, 'sendMessage'>;
  /** `TELEGRAM_ALLOWED_CHAT_ID`, the only chat the bot writes to. */
  readonly chatId: number;
  readonly readLocale: LocaleReader;
};

const lowestServerErrorStatus = 500;

/**
 * Maps a failed Bot API call to what the owner can act on. A `4xx` other than `429` means Telegram
 * refused the token or the chat; a `5xx` or an answer that cannot be read means Telegram did not
 * work, like a connection that failed.
 */
const failureReasonOf = (error: IntegrationError): TelegramTestFailureReason => {
  switch (error.kind) {
    case 'rate-limited':
      return 'rate-limited';
    case 'http-status':
      return error.status < lowestServerErrorStatus ? 'rejected' : 'unreachable';
    case 'timeout':
    case 'network':
    case 'invalid-response':
      return 'unreachable';
    default:
      return assertNever(error);
  }
};

/**
 * `POST /api/telegram/test`: one short message to the owner's chat, in the saved language. Like
 * `POST /api/push/test` it skips quiet hours and the channel matrix. Why a call failed is logged by
 * the Telegram client, without the request URL that carries the token.
 */
export const telegramTestMessageRoutes: FastifyPluginCallbackZod<
  TelegramTestMessageRoutesOptions
> = (app, { client, chatId, readLocale }, done) => {
  app.post(
    '/api/telegram/test',
    { schema: { response: { 200: telegramTestResponseSchema } } },
    async (request): Promise<TelegramTestResponse> => {
      const { title, body } = getDictionary(await readLocale()).notifications.telegramTest;
      const result = await client.sendMessage({ chatId, text: tgHtml`<b>${title}</b>\n${body}` });
      if (result.ok) {
        request.log.info('telegram test message delivered');
        return { status: 'delivered' };
      }
      const reason = failureReasonOf(result.error);
      request.log.warn({ reason }, 'telegram test message failed');
      return { status: 'failed', reason };
    },
  );

  done();
};
