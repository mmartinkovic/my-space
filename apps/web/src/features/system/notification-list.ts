import type { ApiClient } from '@projectu/core-api-client';
import {
  notificationListResponseSchema,
  type NotificationDelivery,
  type NotificationListItem,
  type NotificationListResponse,
} from '@projectu/core-schemas';
import { apiClient } from '../../lib/api-client.ts';
import { unwrap } from '../../lib/unwrap.ts';

/** Rejects with an `ApiRequestError` when the API refuses or cannot be reached. */
export type NotificationListSource = {
  readonly load: () => Promise<NotificationListResponse>;
};

export const createNotificationListSource = ({
  api,
}: {
  readonly api: ApiClient;
}): NotificationListSource => ({
  load: () => unwrap(api.get('/api/notifications', { schema: notificationListResponseSchema })),
});

/** The upcoming and recent notifications over the web API client. */
export const notificationListSource = createNotificationListSource({ api: apiClient });

/** The error the backend's Web Push channel records when no device is subscribed. */
const noPushSubscriptionError = 'No push subscription';

export const isMissingPushSubscription = ({ channel, error }: NotificationDelivery): boolean =>
  channel === 'web_push' && error === noPushSubscriptionError;

/**
 * Why the last attempt failed when no channel's result says it, such as a text that could not be
 * rendered. The backend stores a failure of the channels as "<channel>: <error>", which the
 * deliveries already show; and the error of a sent notification belongs to an earlier attempt.
 */
export const generalError = ({
  status,
  lastError,
  deliveries,
}: NotificationListItem): string | null => {
  if (status === 'sent' || lastError === null) return null;
  const shownByChannel = deliveries.some(
    ({ channel, error }) => error !== null && lastError.includes(`${channel}: ${error}`),
  );
  return shownByChannel ? null : lastError;
};
