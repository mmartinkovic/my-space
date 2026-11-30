import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import {
  authenticationOptionsSchema,
  stepUpResponseSchema,
  stepUpVerifyRequestSchema,
} from '@projectu/core-schemas';
import { AppError } from '../../errors.ts';
import { sessionOf } from '../../plugins/auth.ts';
import type { SessionService } from './session.service.ts';
import type { WebAuthnService } from './webauthn.service.ts';

export type StepUpRoutesOptions = {
  readonly webauthn: WebAuthnService;
  readonly sessions: SessionService;
  readonly clock: () => Date;
};

/**
 * Step-up (SECURITY.md §3 (3)): a passkey assertion inside a signed-in session opens its
 * 10-minute window for the sensitive actions guarded by `assertSteppedUp`. Both routes need a
 * full session (global auth hook), and the challenge is bound to that session.
 */
export const stepUpRoutes: FastifyPluginCallbackZod<StepUpRoutesOptions> = (
  app,
  { webauthn, sessions, clock },
  done,
) => {
  app.post(
    '/api/auth/step-up/options',
    { schema: { response: { 200: authenticationOptionsSchema } } },
    (request) => webauthn.authenticationOptions({ sessionId: sessionOf(request).id, now: clock() }),
  );

  app.post(
    '/api/auth/step-up/verify',
    { schema: { body: stepUpVerifyRequestSchema, response: { 200: stepUpResponseSchema } } },
    async (request) => {
      const session = sessionOf(request);
      const verify = async (): Promise<void> => {
        const { sessionId } = await webauthn.verifyAuthentication({
          response: request.body.response,
          now: clock(),
        });
        if (sessionId !== session.id) {
          // A login challenge or one issued to another session never elevates this session.
          throw new AppError({
            kind: 'bad-request',
            code: 'challenge-expired',
            message: 'The challenge has expired; start again',
          });
        }
      };

      await verify().catch((error: unknown) => {
        if (error instanceof AppError && error.detail.kind === 'bad-request') {
          request.log.warn({ code: error.detail.code }, 'step-up rejected');
        }
        throw error;
      });

      const elevatedUntil = await sessions.elevate(session.id);
      request.log.info('step-up succeeded');
      return { elevatedUntil: elevatedUntil.toISOString() };
    },
  );

  done();
};
