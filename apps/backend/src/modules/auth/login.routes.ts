import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { authenticationOptionsSchema, loginVerifyRequestSchema } from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import { readSessionToken, writeSessionCookie } from '../../plugins/auth.ts';
import type { AuthEventWriter } from './auth-event.ts';
import type { SessionService } from './session.service.ts';
import type { VerifiedAuthentication, WebAuthnService } from './webauthn.service.ts';

/** Dependencies of the login, logout and step-up routes; absent in a process without the `api` role. */
export type LoginOptions = {
  readonly webauthn: WebAuthnService;
  readonly authEvents: AuthEventWriter;
  readonly clock: () => Date;
};

export type LoginRoutesOptions = LoginOptions & { readonly sessions: SessionService };

/**
 * Passkey login (SECURITY.md §3 (2)). Both routes are public and share the login rate limit
 * (SECURITY.md §4, §6); a successful login replaces the request's previous session.
 */
export const loginRoutes: FastifyPluginCallbackZod<LoginRoutesOptions> = (
  app,
  { webauthn, authEvents, clock, sessions },
  done,
) => {
  app.post(
    '/api/auth/login/options',
    { schema: { response: { 200: authenticationOptionsSchema } } },
    () => webauthn.authenticationOptions({ sessionId: null, now: clock() }),
  );

  app.post(
    '/api/auth/login/verify',
    { schema: { body: loginVerifyRequestSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      const userAgent = request.headers['user-agent'];
      const verify = async (): Promise<VerifiedAuthentication> => {
        const verified = await webauthn.verifyAuthentication({
          response: request.body.response,
          now: clock(),
        });
        if (verified.sessionId !== null) {
          // A step-up challenge belongs to a signed-in session and never starts a new one.
          throw new AppError({
            kind: 'bad-request',
            code: 'challenge-expired',
            message: 'The challenge has expired; start again',
          });
        }
        return verified;
      };

      const verified = await verify().catch(async (error: unknown) => {
        if (error instanceof AppError && error.detail.kind === 'bad-request') {
          await authEvents({
            kind: 'login_failed',
            ip: request.ip,
            userAgent: userAgent ?? null,
            detail: error.detail.code ?? error.detail.kind,
          });
          request.log.warn({ code: error.detail.code }, 'login rejected');
        }
        throw error;
      });

      // Session rotation: whatever session the request carried is replaced by a fresh one.
      const previousToken = readSessionToken(request);
      if (previousToken !== undefined) {
        await sessions.revokeByToken(previousToken);
      }
      const { token } = await sessions.create({
        scope: 'full',
        clientKind: 'web',
        userAgent: userAgent ?? '',
        ip: request.ip,
      });
      await authEvents({
        kind: 'login_succeeded',
        ip: request.ip,
        userAgent: userAgent ?? null,
        detail: verified.credential.nickname,
      });
      request.log.info('login succeeded');
      writeSessionCookie(reply, token);
      return reply.code(204).send(null);
    },
  );

  done();
};
