import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { recoveryRequestSchema } from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import { readSessionToken, writeRecoverySessionCookie } from '../../plugins/auth.ts';
import type { AuthEventWriter } from './auth-event.ts';
import {
  hashRecoveryCode,
  normalizeRecoveryCode,
  type RecoveryCodeRepository,
} from './recovery-codes.ts';
import { sendSecurityAlert, type SecurityAlertSender } from './security-alert.ts';
import type { SessionService } from './session.service.ts';

/** Dependencies of the recovery routes; absent in a process without the `api` role. */
export type RecoveryOptions = {
  readonly recoveryCodes: Pick<RecoveryCodeRepository, 'consume'>;
  readonly authEvents: AuthEventWriter;
  readonly securityAlerts: SecurityAlertSender;
  readonly clock: () => Date;
};

export type RecoveryRoutesOptions = RecoveryOptions & { readonly sessions: SessionService };

/**
 * Recovery with a one-time code (SECURITY.md §3 (4)). `POST /api/auth/recovery` is public and has
 * its own rate limit (SECURITY.md §4, §6); a valid code opens a `recovery` session, which the auth
 * hook keeps away from every route except passkey registration (SECURITY.md §2 (E1)).
 */
export const recoveryRoutes: FastifyPluginCallbackZod<RecoveryRoutesOptions> = (
  app,
  { recoveryCodes, authEvents, securityAlerts, clock, sessions },
  done,
) => {
  app.post(
    '/api/auth/recovery',
    { schema: { body: recoveryRequestSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      const userAgent = request.headers['user-agent'];
      const now = clock();
      const code = normalizeRecoveryCode(request.body.code);
      const consumed =
        code !== undefined &&
        (await recoveryCodes.consume({ codeHash: hashRecoveryCode(code), now }));
      if (!consumed) {
        await authEvents({
          kind: 'login_failed',
          ip: request.ip,
          userAgent: userAgent ?? null,
          detail: 'invalid-recovery-code',
        });
        request.log.warn({ code: 'invalid-recovery-code' }, 'recovery rejected');
        // Malformed, unknown, used and replaced codes get the same answer.
        throw new AppError({
          kind: 'bad-request',
          code: 'invalid-recovery-code',
          message: 'The recovery code is not valid',
        });
      }

      // Like a login, the code replaces whatever session the request carried; others stay.
      const previousToken = readSessionToken(request);
      if (previousToken !== undefined) {
        await sessions.revokeByToken(previousToken);
      }
      const { token } = await sessions.create({
        scope: 'recovery',
        clientKind: 'web',
        userAgent: userAgent ?? '',
        ip: request.ip,
      });
      await authEvents({
        kind: 'recovery_code_used',
        ip: request.ip,
        userAgent: userAgent ?? null,
      });
      request.log.warn('recovery code used');
      await sendSecurityAlert({
        send: securityAlerts,
        alert: { kind: 'recovery_code_used', ip: request.ip, at: now },
        log: request.log,
      });
      writeRecoverySessionCookie(reply, token);
      return reply.code(204).send(null);
    },
  );

  done();
};
