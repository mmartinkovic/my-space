import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { telegramStatusResponseSchema, type TelegramStatusResponse } from '@projectu/core-schemas';
import type { TelegramClient, WebhookInfo } from '../../integrations/telegram/client.ts';

/** Dependencies of the webhook status; absent without the `api` role (the route answers 404). */
export type TelegramStatusRoutesOptions = {
  /**
   * `undefined` without the bot token, the webhook secret or the allowed chat: the server then has
   * no webhook route, and the status is `not-configured`.
   */
  readonly client: Pick<TelegramClient, 'getWebhookInfo'> | undefined;
  /** `APP_ORIGIN`, where `telegram:set-webhook` points the webhook. */
  readonly appOrigin: string;
  /** Tests shorten the wait for Telegram. */
  readonly timeoutMs?: number;
};

/** The owner waits for the answer, so this is shorter than the limit of background calls. */
const defaultTimeoutMs = 5_000;

const toResponse = (
  { url, pendingUpdateCount, lastError }: WebhookInfo,
  expectedUrl: string,
): TelegramStatusResponse => {
  if (url === null) {
    return { status: 'not-registered', pendingUpdateCount };
  }
  if (URL.parse(url)?.href !== expectedUrl) {
    // Neither the address nor the error text, which could name it, leaves the server.
    return { status: 'other-url', pendingUpdateCount };
  }
  return {
    status: 'registered',
    pendingUpdateCount,
    lastDeliveryError:
      lastError === null ? null : { at: lastError.at.toISOString(), message: lastError.message },
  };
};

/**
 * `GET /api/telegram/status`: asks Telegram on demand, because only Telegram knows the state of the
 * webhook (ARCHITECTURE.md §1 names this exception to "reads come from DB/cache"). Why a call
 * failed is logged by the Telegram client, without the request URL that carries the token.
 */
export const telegramStatusRoutes: FastifyPluginCallbackZod<TelegramStatusRoutesOptions> = (
  app,
  { client, appOrigin, timeoutMs = defaultTimeoutMs },
  done,
) => {
  const expectedUrl = new URL('/api/telegram/webhook', appOrigin).href;

  app.get(
    '/api/telegram/status',
    { schema: { response: { 200: telegramStatusResponseSchema } } },
    async (): Promise<TelegramStatusResponse> => {
      if (client === undefined) {
        return { status: 'not-configured' };
      }
      const result = await client.getWebhookInfo({ timeoutMs });
      return result.ok ? toResponse(result.data, expectedUrl) : { status: 'unreachable' };
    },
  );

  done();
};
