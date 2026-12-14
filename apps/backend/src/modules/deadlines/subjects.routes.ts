import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { assertNever } from '@projectu/core-domain';
import {
  subjectCreateRequestSchema,
  subjectIdSchema,
  subjectListResponseSchema,
  subjectSchema,
  subjectUpdateRequestSchema,
} from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import type { SubjectRepository, SubjectRow } from './subjects.repository.ts';

/** Dependencies of the subject routes; absent in a process without the `api` role. */
export type SubjectsRoutesOptions = {
  readonly subjects: SubjectRepository;
};

const subjectParamsSchema = z.object({ id: subjectIdSchema });

const toSubject = (row: SubjectRow) => ({
  // Parsing gives the id its brand; a database UUID always passes.
  id: subjectIdSchema.parse(row.id),
  code: row.code,
  name: row.name,
  color: row.color,
  status: row.status,
});

const subjectCodeTaken = (): AppError =>
  new AppError({
    kind: 'conflict',
    code: 'subject-code-taken',
    message: 'Another subject already has this code',
  });

/** School subjects, managed in Settings (features/settings-and-system.md, School). */
export const subjectsRoutes: FastifyPluginCallbackZod<SubjectsRoutesOptions> = (
  app,
  { subjects },
  done,
) => {
  app.get(
    '/api/subjects',
    { schema: { response: { 200: subjectListResponseSchema } } },
    async () => ({ subjects: (await subjects.list()).map(toSubject) }),
  );

  app.post(
    '/api/subjects',
    { schema: { body: subjectCreateRequestSchema, response: { 201: subjectSchema } } },
    async (request, reply) => {
      const result = await subjects.create(request.body);
      switch (result.outcome) {
        case 'code-taken':
          throw subjectCodeTaken();
        case 'created':
          request.log.info({ subjectId: result.subject.id }, 'subject created');
          return reply.code(201).send(toSubject(result.subject));
        default:
          return assertNever(result);
      }
    },
  );

  app.patch(
    '/api/subjects/:id',
    {
      schema: {
        params: subjectParamsSchema,
        body: subjectUpdateRequestSchema,
        response: { 200: subjectSchema },
      },
    },
    async (request) => {
      const result = await subjects.update({ id: request.params.id, changes: request.body });
      switch (result.outcome) {
        case 'not-found':
          throw new AppError({
            kind: 'not-found',
            code: 'subject-not-found',
            message: 'Subject not found',
          });
        case 'code-taken':
          throw subjectCodeTaken();
        case 'updated':
          request.log.info({ subjectId: result.subject.id }, 'subject updated');
          return toSubject(result.subject);
        default:
          return assertNever(result);
      }
    },
  );

  done();
};
