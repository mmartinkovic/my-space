import type { ApiClient } from '@projectu/core-api-client';
import { telegramStatusResponseSchema, type TelegramStatusResponse } from '@projectu/core-schemas';
import { apiClient } from '../../lib/api-client.ts';
import { unwrap } from '../../lib/unwrap.ts';

export const telegramStatusQueryKey = ['telegram', 'status'] as const;

/**
 * Asks the server whether Telegram delivers the bot's messages to it. Resolves also when Telegram
 * did not answer; rejects with an `ApiRequestError` when the API refuses or cannot be reached.
 */
export type LoadTelegramStatus = () => Promise<TelegramStatusResponse>;

export const createLoadTelegramStatus =
  ({ api }: { readonly api: ApiClient }): LoadTelegramStatus =>
  () =>
    unwrap(api.get('/api/telegram/status', { schema: telegramStatusResponseSchema }));

/** The webhook status over the web API client. */
export const loadTelegramStatus = createLoadTelegramStatus({ api: apiClient });
