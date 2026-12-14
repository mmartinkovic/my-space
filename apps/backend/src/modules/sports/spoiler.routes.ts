import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { assertNever } from '@projectu/core-domain';
import {
  spoilerSettingsSchema,
  spoilerSettingsUpdateRequestSchema,
  sportEventIdSchema,
} from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import type { SpoilerService } from './spoiler.service.ts';

/** Dependencies of the spoiler routes; absent in a process without the `api` role. */
export type SpoilerRoutesOptions = {
  readonly spoilers: SpoilerService;
};

const eventParamsSchema = z.object({ id: sportEventIdSchema });

/** Spoiler settings and the "Watched" mark of an event (features/spoiler-mode.md "API"). */
export const spoilerRoutes: FastifyPluginCallbackZod<SpoilerRoutesOptions> = (
  app,
  { spoilers },
  done,
) => {
  app.get(
    '/api/sports/spoiler-settings',
    { schema: { response: { 200: spoilerSettingsSchema } } },
    () => spoilers.readSettings(),
  );

  app.patch(
    '/api/sports/spoiler-settings',
    {
      schema: {
        body: spoilerSettingsUpdateRequestSchema,
        response: { 200: spoilerSettingsSchema },
      },
    },
    async (request) => {
      const settings = await spoilers.updateSettings(request.body);
      request.log.info({ changes: request.body }, 'spoiler settings updated');
      return settings;
    },
  );

  app.put(
    '/api/sports/events/:id/watch',
    { schema: { params: eventParamsSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      const outcome = await spoilers.markWatched(request.params.id);
      switch (outcome) {
        case 'event-not-found':
          throw new AppError({
            kind: 'not-found',
            code: 'sport-event-not-found',
            message: 'Sport event not found',
          });
        case 'watched':
          request.log.info({ sportEventId: request.params.id }, 'sport event marked as watched');
          return reply.code(204).send(null);
        default:
          return assertNever(outcome);
      }
    },
  );

  app.delete(
    '/api/sports/events/:id/watch',
    { schema: { params: eventParamsSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      await spoilers.unmarkWatched(request.params.id);
      request.log.info({ sportEventId: request.params.id }, 'sport event marked as not watched');
      return reply.code(204).send(null);
    },
  );

  done();
};
