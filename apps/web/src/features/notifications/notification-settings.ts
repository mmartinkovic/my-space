import type { ApiClient } from '@projectu/core-api-client';
import {
  notificationSettingsSchema,
  type NotificationSettings,
  type NotificationSettingsUpdateRequest,
} from '@projectu/core-schemas';
import { apiClient } from '../../lib/api-client.ts';
import { unwrap } from '../../lib/unwrap.ts';

/** Both sections of Settings → Notifications read and update these settings. */
export const notificationSettingsQueryKey = ['notifications', 'settings'] as const;

/** Every call rejects with an `ApiRequestError` when the API refuses or cannot be reached. */
export type NotificationSettingsApi = {
  readonly read: () => Promise<NotificationSettings>;
  /** Stores only what the request names and answers the full settings. */
  readonly update: (request: NotificationSettingsUpdateRequest) => Promise<NotificationSettings>;
};

export const createNotificationSettingsApi = ({
  api,
}: {
  readonly api: ApiClient;
}): NotificationSettingsApi => ({
  read: () =>
    unwrap(api.get('/api/notifications/settings', { schema: notificationSettingsSchema })),
  update: (request) =>
    unwrap(
      api.patch('/api/notifications/settings', {
        schema: notificationSettingsSchema,
        body: request,
      }),
    ),
});

/** The notification settings over the web API client. */
export const notificationSettingsApi = createNotificationSettingsApi({ api: apiClient });
