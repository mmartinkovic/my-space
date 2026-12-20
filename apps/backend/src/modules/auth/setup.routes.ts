import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { assertNever } from '@projectu/core-domain';
import {
  registrationOptionsSchema,
  setupOptionsRequestSchema,
  setupVerifyRequestSchema,
  setupVerifyResponseSchema,
} from '@projectu/core-schemas';
import { AppError } from '../../errors.ts';
import { writeSessionCookie } from '../../plugins/auth.ts';
import type { AuthEventWriter } from './auth-event.ts';
import { generateRecoveryCodes } from './recovery-codes.ts';
import { sendSecurityAlert, type SecurityAlertSender } from './security-alert.ts';
import type { SessionService } from './session.service.ts';
import type { SetupAccess, SetupRepository, SetupTokenCheck } from './setup.repository.ts';
import type { WebAuthnService } from './webauthn.service.ts';

/** Disabled setup (no `api` role) needs no dependencies; its routes answer 404. */
export type SetupOptions =
  | { readonly enabled: false }
  | {
      readonly enabled: true;
      /** Env `SETUP_TOKEN`: opens the very first setup; `undefined` = only a reset token can. */
      readonly envSetupToken: string | undefined;
      readonly repository: SetupRepository;
      readonly webauthn: WebAuthnService;
      readonly authEvents: AuthEventWriter;
      readonly securityAlerts: SecurityAlertSender;
      readonly clock: () => Date;
    };

type EnabledSetup = Extract<SetupOptions, { readonly enabled: true }>;

export type SetupRoutesOptions = {
  readonly setup: SetupOptions;
  readonly sessions: SessionService;
};

const setupUnavailable = (): AppError =>
  new AppError({ kind: 'not-found', code: 'setup-unavailable', message: 'Setup is not available' });

const accessError = (access: Exclude<SetupAccess, 'open'>): AppError => {
  switch (access) {
    case 'closed':
      return setupUnavailable();
    case 'invalid-token':
      return new AppError({
        kind: 'unauthorized',
        code: 'invalid-setup-token',
        message: 'Invalid setup token',
      });
    default:
      return assertNever(access);
  }
};

/**
 * Both setup routes are public (SECURITY.md §4). Setup is open only while no passkey exists and
 * a token can open it (else 404); a wrong or expired token gets 401.
 */
const assertSetupOpen = async (
  setup: SetupOptions,
  given: string,
): Promise<{ readonly setup: EnabledSetup; readonly token: SetupTokenCheck }> => {
  if (!setup.enabled) {
    throw setupUnavailable();
  }
  const token = { given, envToken: setup.envSetupToken, now: setup.clock() };
  const access = await setup.repository.access(token);
  if (access !== 'open') {
    throw accessError(access);
  }
  return { setup, token };
};

/** First passkey + recovery codes (SECURITY.md §3 (1, 5)); ends with a full session. */
export const setupRoutes: FastifyPluginCallbackZod<SetupRoutesOptions> = (
  app,
  { setup, sessions },
  done,
) => {
  app.post(
    '/api/auth/setup/options',
    {
      schema: {
        body: setupOptionsRequestSchema,
        response: { 200: registrationOptionsSchema },
      },
    },
    async (request) => {
      const {
        setup: { repository, webauthn },
        token: { now },
      } = await assertSetupOpen(setup, request.body.setupToken);
      return webauthn.registrationOptions({
        userHandle: await repository.userHandle(now),
        // Setup is open only while no passkey exists.
        excludeCredentialIds: [],
        sessionId: null,
        now,
      });
    },
  );

  app.post(
    '/api/auth/setup/verify',
    {
      schema: {
        body: setupVerifyRequestSchema,
        response: { 200: setupVerifyResponseSchema },
      },
    },
    async (request, reply) => {
      const { setupToken, nickname, response } = request.body;
      const {
        setup: { repository, webauthn, authEvents, securityAlerts },
        token,
      } = await assertSetupOpen(setup, setupToken);
      const verified = await webauthn.verifyRegistration({ response, nickname, now: token.now });
      if (verified.sessionId !== null) {
        // A registration challenge of a signed-in ceremony (recovery) never completes setup.
        throw new AppError({
          kind: 'bad-request',
          code: 'challenge-expired',
          message: 'The challenge has expired; start again',
        });
      }

      const { displayCodes, codeHashes } = generateRecoveryCodes();
      const outcome = await repository.complete({
        credential: verified.credential,
        recoveryCodeHashes: codeHashes,
        token,
      });
      if (outcome !== 'completed') {
        throw accessError(outcome);
      }

      const userAgent = request.headers['user-agent'];
      const { token: sessionToken } = await sessions.create({
        scope: 'full',
        clientKind: 'web',
        userAgent: userAgent ?? '',
        ip: request.ip,
      });
      await authEvents({
        kind: 'setup_completed',
        ip: request.ip,
        userAgent: userAgent ?? null,
        detail: verified.credential.nickname,
      });
      request.log.info('setup completed: first passkey registered');
      await sendSecurityAlert({
        send: securityAlerts,
        alert: { kind: 'setup_completed', at: token.now },
        log: request.log,
      });
      writeSessionCookie(reply, sessionToken);
      return { recoveryCodes: [...displayCodes] };
    },
  );

  done();
};
