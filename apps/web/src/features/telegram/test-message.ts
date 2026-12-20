import type { ApiClient } from '@projectu/core-api-client';
import { telegramTestResponseSchema, type TelegramTestResponse } from '@projectu/core-schemas';
import { apiClient } from '../../lib/api-client.ts';
import { unwrap } from '../../lib/unwrap.ts';

/**
 * Asks the server to send the test message to the owner's chat. Resolves also when Telegram did
 * not take it; rejects with an `ApiRequestError` when the API refuses or cannot be reached.
 */
export type SendTelegramTestMessage = () => Promise<TelegramTestResponse>;

export const createSendTelegramTestMessage =
  ({ api }: { readonly api: ApiClient }): SendTelegramTestMessage =>
  () =>
    unwrap(api.post('/api/telegram/test', { schema: telegramTestResponseSchema }));

/** The test message over the web API client. */
export const sendTelegramTestMessage = createSendTelegramTestMessage({ api: apiClient });
