import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import {
  recoveryCodeStatusResponseSchema,
  recoveryCodesResponseSchema,
  recoveryPasskeyVerifyRequestSchema,
  recoveryRequestSchema,
  registrationOptionsSchema,
} from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import {
  readSessionToken,
  sessionOf,
  writeRecoverySessionCookie,
  writeSessionCookie,
} from '../../plugins/auth.ts';
import type { AuthEventWriter } from './auth-event.ts';
import type { CredentialRepository } from './credential.repository.ts';
import {
  hashRecoveryCode,
  issueRecoveryCodes,
  normalizeRecoveryCode,
  type RecoveryCodeRepository,
} from './recovery-codes.ts';
import { sendSecurityAlert, type SecurityAlertSender } from './security-alert.ts';
import type { SessionService } from './session.service.ts';
import { assertSteppedUp } from './step-up.ts';
import type { NewCredentialRow, WebAuthnService } from './webauthn.service.ts';

/** Dependencies of the recovery routes; absent in a process without the `api` role. */
export type RecoveryOptions = {
  readonly recoveryCodes: Pick<RecoveryCodeRepository, 'consume' | 'replaceAll' | 'countUnused'>;
  readonly webauthn: Pick<WebAuthnService, 'registrationOptions' | 'verifyRegistration'>;
  readonly credentials: Pick<CredentialRepository, 'list' | 'userHandle' | 'add'>;
  readonly authEvents: AuthEventWriter;
  readonly securityAlerts: SecurityAlertSender;
  readonly clock: () => Date;
};

export type RecoveryRoutesOptions = RecoveryOptions & { readonly sessions: SessionService };

/**
 * Recovery with a one-time code (SECURITY.md §3 (4)). `POST /api/auth/recovery` is public and has
 * its own rate limit (SECURITY.md §4, §6); a valid code opens a `recovery` session, which the auth
 * hook lets reach only `POST /api/auth/recovery/passkey/{options,verify}` (SECURITY.md §2 (E1)).
 * Registering a passkey there ends the recovery session and opens a full one.
 * `GET /api/auth/recovery-codes` counts the unused codes (full session); `POST` replaces them and
 * also needs step-up.
 */
export const recoveryRoutes: FastifyPluginCallbackZod<RecoveryRoutesOptions> = (
  app,
  { recoveryCodes, webauthn, credentials, authEvents, securityAlerts, clock, sessions },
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
        alert: { kind: 'recovery_code_used', at: now },
        log: request.log,
      });
      writeRecoverySessionCookie(reply, token);
      return reply.code(204).send(null);
    },
  );

  // The auth hook admits only a recovery session to the two routes below.
  app.post(
    '/api/auth/recovery/passkey/options',
    { schema: { response: { 200: registrationOptionsSchema } } },
    async (request) => {
      const registered = await credentials.list();
      return webauthn.registrationOptions({
        userHandle: await credentials.userHandle(),
        excludeCredentialIds: registered.map((credential) => credential.credentialId),
        sessionId: sessionOf(request).id,
        now: clock(),
      });
    },
  );

  app.post(
    '/api/auth/recovery/passkey/verify',
    { schema: { body: recoveryPasskeyVerifyRequestSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      const recoverySession = sessionOf(request);
      const userAgent = request.headers['user-agent'];
      const verify = async (): Promise<NewCredentialRow> => {
        const verified = await webauthn.verifyRegistration({
          response: request.body.response,
          nickname: request.body.nickname,
          now: clock(),
        });
        if (verified.sessionId !== recoverySession.id) {
          // A setup challenge or one issued to another session never adds a passkey here.
          throw new AppError({
            kind: 'bad-request',
            code: 'challenge-expired',
            message: 'The challenge has expired; start again',
          });
        }
        return verified.credential;
      };

      const credential = await verify().catch((error: unknown) => {
        if (error instanceof AppError && error.detail.kind === 'bad-request') {
          request.log.warn({ code: error.detail.code }, 'recovery passkey registration rejected');
        }
        throw error;
      });

      // Ending the recovery session first makes the upgrade one-shot: of two concurrent
      // verifications, or one racing a revocation from the sessions list, only one goes on.
      if (!(await sessions.revoke(recoverySession.id))) {
        throw new AppError({ kind: 'unauthorized', message: 'Authentication required' });
      }
      const added = await credentials.add(credential);
      if (added === undefined) {
        throw new AppError({
          kind: 'conflict',
          code: 'passkey-already-registered',
          message: 'This passkey is already registered',
        });
      }
      const { token } = await sessions.create({
        scope: 'full',
        clientKind: recoverySession.clientKind,
        userAgent: userAgent ?? '',
        ip: request.ip,
      });
      await authEvents({
        kind: 'passkey_added',
        ip: request.ip,
        userAgent: userAgent ?? null,
        detail: added.nickname,
      });
      request.log.warn({ passkeyId: added.id }, 'passkey added by a recovery session');
      await sendSecurityAlert({
        send: securityAlerts,
        alert: { kind: 'passkey_added', at: clock() },
        log: request.log,
      });
      writeSessionCookie(reply, token);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/api/auth/recovery-codes',
    { schema: { response: { 200: recoveryCodeStatusResponseSchema } } },
    async () => ({ remaining: await recoveryCodes.countUnused() }),
  );

  app.post(
    '/api/auth/recovery-codes',
    { schema: { response: { 200: recoveryCodesResponseSchema } } },
    async (request) => {
      const now = clock();
      assertSteppedUp({ session: sessionOf(request), now });
      // One transaction deletes the old batch, used and unused codes alike, and stores the new one.
      const displayCodes = await issueRecoveryCodes(recoveryCodes);
      await authEvents({
        kind: 'recovery_codes_regenerated',
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      request.log.warn('recovery codes regenerated');
      await sendSecurityAlert({
        send: securityAlerts,
        alert: { kind: 'recovery_codes_regenerated', at: now },
        log: request.log,
      });
      return { recoveryCodes: [...displayCodes] };
    },
  );

  done();
};
