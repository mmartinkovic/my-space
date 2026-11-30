import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { z } from 'zod';
import { clearSessionCookie, sessionOf } from '../../plugins/auth.ts';
import type { AuthEventWriter } from './auth-event.ts';
import type { SessionService } from './session.service.ts';

export type LogoutRoutesOptions = {
  readonly sessions: SessionService;
  readonly authEvents: AuthEventWriter;
};

/**
 * Logout (SECURITY.md §3 (6)). Both routes need a full session (global auth hook) and answer
 * 204 with a cookie that the browser drops at once.
 */
export const logoutRoutes: FastifyPluginCallbackZod<LogoutRoutesOptions> = (
  app,
  { sessions, authEvents },
  done,
) => {
  app.post(
    '/api/auth/logout',
    { schema: { response: { 204: z.null() } } },
    async (request, reply) => {
      await sessions.revoke(sessionOf(request).id);
      await authEvents({
        kind: 'session_revoked',
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        detail: 'logout',
      });
      clearSessionCookie(reply);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/api/auth/logout/everywhere',
    { schema: { response: { 204: z.null() } } },
    async (request, reply) => {
      const revoked = await sessions.revokeAll();
      await authEvents({
        kind: 'session_revoked',
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        detail: `logout everywhere: ${String(revoked)} sessions`,
      });
      request.log.info({ revoked }, 'logged out everywhere');
      clearSessionCookie(reply);
      return reply.code(204).send(null);
    },
  );

  done();
};
