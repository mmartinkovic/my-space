import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import {
  registrationOptionsSchema,
  setupOptionsRequestSchema,
  setupVerifyRequestSchema,
  setupVerifyResponseSchema,
} from '@projectu/core-schemas';
import { AppError } from '../../errors.ts';
import { sessionCookieName, sessionCookieOptions } from '../../plugins/auth.ts';
import type { AuthEventWriter } from './auth-event.ts';
import { generateRecoveryCodes } from './recovery-codes.ts';
import { fullSessionLifetimeMs, type SessionService } from './session.service.ts';
import type { SetupRepository } from './setup.repository.ts';
import type { WebAuthnService } from './webauthn.service.ts';

/** Without `SETUP_TOKEN` setup is disabled and needs no dependencies. */
export type SetupOptions =
  | { readonly setupToken: undefined }
  | {
      readonly setupToken: string;
      readonly repository: SetupRepository;
      readonly webauthn: WebAuthnService;
      readonly authEvents: AuthEventWriter;
      readonly clock: () => Date;
    };

type EnabledSetup = Extract<SetupOptions, { readonly setupToken: string }>;

export type SetupRoutesOptions = {
  readonly setup: SetupOptions;
  readonly sessions: SessionService;
};

const setupUnavailable = (): AppError =>
  new AppError({ kind: 'not-found', code: 'setup-unavailable', message: 'Setup is not available' });

const sha256 = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

/** Constant-time comparison; hashing first gives both sides the same length. */
const isSetupToken = ({ expected, given }: { readonly expected: string; readonly given: string }) =>
  timingSafeEqual(sha256(expected), sha256(given));

/**
 * Both setup routes are public (SECURITY.md §4) and open only while no passkey exists and
 * `SETUP_TOKEN` is configured (else 404); a wrong token gets 401.
 */
const assertSetupOpen = async (setup: SetupOptions, setupToken: string): Promise<EnabledSetup> => {
  if (setup.setupToken === undefined || (await setup.repository.hasCredentials())) {
    throw setupUnavailable();
  }
  if (!isSetupToken({ expected: setup.setupToken, given: setupToken })) {
    throw new AppError({
      kind: 'unauthorized',
      code: 'invalid-setup-token',
      message: 'Invalid setup token',
    });
  }
  return setup;
};

/** First passkey + recovery codes (SECURITY.md §3 (1)); ends with a full session. */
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
      const { repository, webauthn, clock } = await assertSetupOpen(setup, request.body.setupToken);
      const now = clock();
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
      const { repository, webauthn, authEvents, clock } = await assertSetupOpen(setup, setupToken);
      const verified = await webauthn.verifyRegistration({ response, nickname, now: clock() });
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
      });
      if (outcome === 'already-set-up') {
        throw setupUnavailable();
      }

      const userAgent = request.headers['user-agent'];
      const { token } = await sessions.create({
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
      reply.header(
        'set-cookie',
        app.serializeCookie(sessionCookieName, token, {
          ...sessionCookieOptions,
          maxAge: fullSessionLifetimeMs / 1000,
        }),
      );
      return { recoveryCodes: [...displayCodes] };
    },
  );

  done();
};
