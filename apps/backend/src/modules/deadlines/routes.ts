import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { assertNever } from '@projectu/core-domain';
import {
  deadlineCreateRequestSchema,
  deadlineIdSchema,
  deadlineListQuerySchema,
  deadlineListResponseSchema,
  deadlineSchema,
  deadlineUpdateRequestSchema,
  subjectIdSchema,
} from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import type { DeadlineRepository, DeadlineRow } from './repository.ts';

/** Dependencies of the deadline routes; absent in a process without the `api` role. */
export type DeadlinesRoutesOptions = {
  readonly deadlines: DeadlineRepository;
  readonly clock: () => Date;
};

const deadlineParamsSchema = z.object({ id: deadlineIdSchema });

/** API shape of a deadline row; the inbox conversion answers with it too. */
export const toDeadline = (row: DeadlineRow) => ({
  // Parsing gives the ids their brand; a database UUID always passes.
  id: deadlineIdSchema.parse(row.id),
  title: row.title,
  subjectId: row.subjectId === null ? null : subjectIdSchema.parse(row.subjectId),
  dueAt: row.dueAt.toISOString(),
  priority: row.priority,
  status: row.status,
  completedAt: row.completedAt === null ? null : row.completedAt.toISOString(),
  notes: row.notes,
  reminderOffsetsDays: row.reminderOffsetsDays,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const deadlineNotFound = (): AppError =>
  new AppError({ kind: 'not-found', code: 'deadline-not-found', message: 'Deadline not found' });

/** The missing subject is a wrong value in the body, so it is a 400 and not a 404. */
export const unknownSubject = (): AppError =>
  new AppError({
    kind: 'bad-request',
    code: 'unknown-subject',
    message: 'No subject has this id',
  });

/** School deadlines (features/deadlines.md). */
export const deadlinesRoutes: FastifyPluginCallbackZod<DeadlinesRoutesOptions> = (
  app,
  { deadlines, clock },
  done,
) => {
  app.get(
    '/api/deadlines',
    {
      schema: {
        querystring: deadlineListQuerySchema,
        response: { 200: deadlineListResponseSchema },
      },
    },
    async (request) => {
      const rows = await deadlines.list({ ...request.query, now: clock() });
      return { deadlines: rows.map(toDeadline) };
    },
  );

  app.post(
    '/api/deadlines',
    { schema: { body: deadlineCreateRequestSchema, response: { 201: deadlineSchema } } },
    async (request, reply) => {
      const result = await deadlines.create({ values: request.body, now: clock() });
      switch (result.outcome) {
        case 'unknown-subject':
          throw unknownSubject();
        case 'created':
          request.log.info({ deadlineId: result.deadline.id }, 'deadline created');
          return reply.code(201).send(toDeadline(result.deadline));
        default:
          return assertNever(result);
      }
    },
  );

  app.get(
    '/api/deadlines/:id',
    { schema: { params: deadlineParamsSchema, response: { 200: deadlineSchema } } },
    async (request) => {
      const row = await deadlines.get(request.params.id);
      if (row === undefined) {
        throw deadlineNotFound();
      }
      return toDeadline(row);
    },
  );

  app.patch(
    '/api/deadlines/:id',
    {
      schema: {
        params: deadlineParamsSchema,
        body: deadlineUpdateRequestSchema,
        response: { 200: deadlineSchema },
      },
    },
    async (request) => {
      const result = await deadlines.update({
        id: request.params.id,
        changes: request.body,
        now: clock(),
      });
      switch (result.outcome) {
        case 'not-found':
          throw deadlineNotFound();
        case 'unknown-subject':
          throw unknownSubject();
        case 'updated':
          request.log.info({ deadlineId: result.deadline.id }, 'deadline updated');
          return toDeadline(result.deadline);
        default:
          return assertNever(result);
      }
    },
  );

  app.delete(
    '/api/deadlines/:id',
    { schema: { params: deadlineParamsSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      if (!(await deadlines.remove(request.params.id))) {
        throw deadlineNotFound();
      }
      request.log.info({ deadlineId: request.params.id }, 'deadline deleted');
      return reply.code(204).send(null);
    },
  );

  done();
};
