import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import {
  notificationIdSchema,
  notificationListResponseSchema,
  type NotificationListItem,
} from '@projectu/core-schemas';
import type { ListedNotification, NotificationListReader } from './list.repository.ts';

/** Dependencies of the notification list; absent in a process without the `api` role. */
export type NotificationListRoutesOptions = { readonly notifications: NotificationListReader };

/** Notifications in each list of `GET /api/notifications`; there is no paging. */
export const notificationListLimit = 50;

const toListItem = (row: ListedNotification): NotificationListItem => ({
  // Parsing gives the id its brand; a database UUID always passes.
  id: notificationIdSchema.parse(row.id),
  type: row.type,
  status: row.status,
  scheduledFor: row.scheduledFor.toISOString(),
  expiresAt: row.expiresAt?.toISOString() ?? null,
  sentAt: row.sentAt?.toISOString() ?? null,
  lastError: row.lastError,
  deliveries: row.deliveries.map(({ channel, status, error, attemptedAt }) => ({
    channel,
    status,
    error,
    attemptedAt: attemptedAt.toISOString(),
  })),
});

/**
 * Upcoming and recent notifications for the System page (features/settings-and-system.md). Needs a
 * full session (global auth hook); reading the list is not a sensitive action, so no step-up.
 */
export const notificationListRoutes: FastifyPluginCallbackZod<NotificationListRoutesOptions> = (
  app,
  { notifications },
  done,
) => {
  app.get(
    '/api/notifications',
    { schema: { response: { 200: notificationListResponseSchema } } },
    async () => {
      const { upcoming, recent } = await notifications({ limit: notificationListLimit });
      return { upcoming: upcoming.map(toListItem), recent: recent.map(toListItem) };
    },
  );

  done();
};
