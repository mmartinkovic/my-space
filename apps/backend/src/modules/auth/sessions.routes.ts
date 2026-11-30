import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { sessionIdSchema, sessionListResponseSchema } from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import { clearSessionCookie, sessionOf } from '../../plugins/auth.ts';
import type { AuthEventWriter } from './auth-event.ts';
import type { SessionRow } from './session.repository.ts';
import type { SessionService } from './session.service.ts';
import { assertSteppedUp } from './step-up.ts';

export type SessionsRoutesOptions = {
  readonly sessions: SessionService;
  readonly authEvents: AuthEventWriter;
  readonly clock: () => Date;
};

const sessionParamsSchema = z.object({ id: sessionIdSchema });

const toSession = ({
  row,
  currentId,
}: {
  readonly row: SessionRow;
  readonly currentId: string;
}) => ({
  // Parsing gives the id its brand; a database UUID always passes.
  id: sessionIdSchema.parse(row.id),
  scope: row.scope,
  clientKind: row.clientKind,
  createdAt: row.createdAt.toISOString(),
  lastSeenAt: row.lastSeenAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  userAgent: row.userAgent,
  ip: row.ip,
  current: row.id === currentId,
});

/**
 * Active sessions (features/auth.md, SECURITY.md §3 (3, 6)). Both routes need a full session
 * (global auth hook); revoking another session also needs an open step-up window, while revoking
 * the current one works like logout.
 */
export const sessionsRoutes: FastifyPluginCallbackZod<SessionsRoutesOptions> = (
  app,
  { sessions, authEvents, clock },
  done,
) => {
  app.get(
    '/api/auth/sessions',
    { schema: { response: { 200: sessionListResponseSchema } } },
    async (request) => {
      const currentId = sessionOf(request).id;
      const rows = await sessions.listActive();
      return { sessions: rows.map((row) => toSession({ row, currentId })) };
    },
  );

  app.delete(
    '/api/auth/sessions/:id',
    { schema: { params: sessionParamsSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      const current = sessionOf(request);
      const isCurrent = request.params.id === current.id;
      if (!isCurrent) {
        assertSteppedUp({ session: current, now: clock() });
      }
      const revoked = await sessions.revoke(request.params.id);
      if (!revoked) {
        throw new AppError({
          kind: 'not-found',
          code: 'session-not-found',
          message: 'Session not found',
        });
      }
      await authEvents({
        kind: 'session_revoked',
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        detail: isCurrent ? 'logout' : `revoked session ${request.params.id}`,
      });
      request.log.info({ revokedSessionId: request.params.id, isCurrent }, 'session revoked');
      if (isCurrent) {
        clearSessionCookie(reply);
      }
      return reply.code(204).send(null);
    },
  );

  done();
};
