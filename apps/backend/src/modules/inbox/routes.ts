import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { assertNever } from '@projectu/core-domain';
import {
  deadlineCreateRequestSchema,
  deadlineIdSchema,
  inboxConversionResponseSchema,
  inboxItemCreateRequestSchema,
  inboxItemIdSchema,
  inboxItemSchema,
  inboxListQuerySchema,
  inboxListResponseSchema,
} from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import { toDeadline, unknownSubject } from '../deadlines/routes.ts';
import type { InboxItemRow, InboxRepository } from './repository.ts';

/** Dependencies of the inbox routes; absent in a process without the `api` role. */
export type InboxRoutesOptions = {
  readonly inbox: InboxRepository;
  readonly clock: () => Date;
};

const inboxItemParamsSchema = z.object({ id: inboxItemIdSchema });

const toInboxItem = (row: InboxItemRow) => ({
  // Parsing gives the ids their brand; a database UUID always passes.
  id: inboxItemIdSchema.parse(row.id),
  body: row.body,
  url: row.url,
  source: row.source,
  status: row.status,
  convertedDeadlineId:
    row.convertedDeadlineId === null ? null : deadlineIdSchema.parse(row.convertedDeadlineId),
  triagedAt: row.triagedAt === null ? null : row.triagedAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
});

const inboxItemNotFound = (): AppError =>
  new AppError({
    kind: 'not-found',
    code: 'inbox-item-not-found',
    message: 'Inbox item not found',
  });

/** Only an open item can be triaged (features/inbox.md "Assumptions"). */
const inboxItemNotOpen = (): AppError =>
  new AppError({
    kind: 'conflict',
    code: 'inbox-item-not-open',
    message: 'The inbox item was already archived or converted',
  });

/** Quick capture and triage (features/inbox.md). */
export const inboxRoutes: FastifyPluginCallbackZod<InboxRoutesOptions> = (
  app,
  { inbox, clock },
  done,
) => {
  app.get(
    '/api/inbox',
    { schema: { querystring: inboxListQuerySchema, response: { 200: inboxListResponseSchema } } },
    async (request) => {
      const rows = await inbox.list({ view: request.query.view, now: clock() });
      return { items: rows.map(toInboxItem) };
    },
  );

  app.post(
    '/api/inbox',
    { schema: { body: inboxItemCreateRequestSchema, response: { 201: inboxItemSchema } } },
    async (request, reply) => {
      const row = await inbox.create({ body: request.body.body, source: 'app', now: clock() });
      request.log.info({ inboxItemId: row.id }, 'inbox item captured');
      return reply.code(201).send(toInboxItem(row));
    },
  );

  app.post(
    '/api/inbox/:id/archive',
    { schema: { params: inboxItemParamsSchema, response: { 200: inboxItemSchema } } },
    async (request) => {
      const result = await inbox.archive({ id: request.params.id, now: clock() });
      switch (result.outcome) {
        case 'not-found':
          throw inboxItemNotFound();
        case 'not-open':
          throw inboxItemNotOpen();
        case 'archived':
          request.log.info({ inboxItemId: result.item.id }, 'inbox item archived');
          return toInboxItem(result.item);
        default:
          return assertNever(result);
      }
    },
  );

  app.post(
    '/api/inbox/:id/convert-to-deadline',
    {
      schema: {
        params: inboxItemParamsSchema,
        body: deadlineCreateRequestSchema,
        response: { 200: inboxConversionResponseSchema },
      },
    },
    async (request) => {
      const result = await inbox.convertToDeadline({
        id: request.params.id,
        values: request.body,
        now: clock(),
      });
      switch (result.outcome) {
        case 'not-found':
          throw inboxItemNotFound();
        case 'not-open':
          throw inboxItemNotOpen();
        case 'unknown-subject':
          throw unknownSubject();
        case 'converted':
          request.log.info(
            { inboxItemId: result.item.id, deadlineId: result.deadline.id },
            'inbox item converted to a deadline',
          );
          return { item: toInboxItem(result.item), deadline: toDeadline(result.deadline) };
        default:
          return assertNever(result);
      }
    },
  );

  app.delete(
    '/api/inbox/:id',
    { schema: { params: inboxItemParamsSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      if (!(await inbox.remove(request.params.id))) {
        throw inboxItemNotFound();
      }
      request.log.info({ inboxItemId: request.params.id }, 'inbox item deleted');
      return reply.code(204).send(null);
    },
  );

  done();
};
