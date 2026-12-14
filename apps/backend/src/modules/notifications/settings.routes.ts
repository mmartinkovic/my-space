import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import {
  notificationSettingsSchema,
  notificationSettingsUpdateRequestSchema,
} from '@projectu/core-schemas';
import type { NotificationSettingsRepository } from './settings.repository.ts';

/** Dependencies of the settings routes; absent in a process without the `api` role. */
export type NotificationSettingsRoutesOptions = {
  readonly settings: NotificationSettingsRepository;
  readonly clock: () => Date;
};

/** Channel matrix and quiet hours (features/notifications.md "Settings API"). */
export const notificationSettingsRoutes: FastifyPluginCallbackZod<
  NotificationSettingsRoutesOptions
> = (app, { settings, clock }, done) => {
  app.get(
    '/api/notifications/settings',
    { schema: { response: { 200: notificationSettingsSchema } } },
    () => settings.read(),
  );

  app.patch(
    '/api/notifications/settings',
    {
      schema: {
        body: notificationSettingsUpdateRequestSchema,
        response: { 200: notificationSettingsSchema },
      },
    },
    async (request) => {
      const updated = await settings.update({ changes: request.body, now: clock() });
      request.log.info({ changes: request.body }, 'notification settings updated');
      return updated;
    },
  );

  done();
};
