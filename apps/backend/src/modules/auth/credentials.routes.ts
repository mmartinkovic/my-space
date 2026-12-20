import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { assertNever } from '@projectu/core-domain';
import {
  passkeyAddVerifyRequestSchema,
  passkeyIdSchema,
  passkeyListResponseSchema,
  passkeyRenameRequestSchema,
  passkeySchema,
  registrationOptionsSchema,
} from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import { sessionOf } from '../../plugins/auth.ts';
import type { AuthEventWriter } from './auth-event.ts';
import type { CredentialRepository, CredentialRow } from './credential.repository.ts';
import { sendSecurityAlert, type SecurityAlertSender } from './security-alert.ts';
import { assertSteppedUp } from './step-up.ts';
import type { NewCredentialRow, WebAuthnService } from './webauthn.service.ts';

/** Dependencies of the passkey management routes; absent in a process without the `api` role. */
export type PasskeyOptions = {
  readonly webauthn: WebAuthnService;
  readonly credentials: CredentialRepository;
  readonly authEvents: AuthEventWriter;
  readonly securityAlerts: SecurityAlertSender;
  readonly clock: () => Date;
};

const passkeyParamsSchema = z.object({ id: passkeyIdSchema });

const toPasskey = (row: CredentialRow) => ({
  // Parsing gives the id its brand; a database UUID always passes.
  id: passkeyIdSchema.parse(row.id),
  nickname: row.nickname,
  deviceType: row.deviceType,
  backedUp: row.backedUp,
  createdAt: row.createdAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
});

const passkeyNotFound = (): AppError =>
  new AppError({ kind: 'not-found', code: 'passkey-not-found', message: 'Passkey not found' });

/**
 * Passkey management (features/auth.md, SECURITY.md §3 (3)). Every route needs a full session
 * (global auth hook); adding and deleting a passkey also need an open step-up window.
 */
export const credentialsRoutes: FastifyPluginCallbackZod<PasskeyOptions> = (
  app,
  { webauthn, credentials, authEvents, securityAlerts, clock },
  done,
) => {
  app.get(
    '/api/auth/passkeys',
    { schema: { response: { 200: passkeyListResponseSchema } } },
    async () => ({ passkeys: (await credentials.list()).map(toPasskey) }),
  );

  app.post(
    '/api/auth/passkeys/options',
    { schema: { response: { 200: registrationOptionsSchema } } },
    async (request) => {
      const session = sessionOf(request);
      const now = clock();
      // Checked here too, so the client runs the step-up before the passkey ceremony, not after it.
      assertSteppedUp({ session, now });
      const registered = await credentials.list();
      return webauthn.registrationOptions({
        userHandle: await credentials.userHandle(),
        excludeCredentialIds: registered.map((credential) => credential.credentialId),
        sessionId: session.id,
        now,
      });
    },
  );

  app.post(
    '/api/auth/passkeys/verify',
    { schema: { body: passkeyAddVerifyRequestSchema, response: { 201: passkeySchema } } },
    async (request, reply) => {
      const session = sessionOf(request);
      assertSteppedUp({ session, now: clock() });
      const verify = async (): Promise<NewCredentialRow> => {
        const verified = await webauthn.verifyRegistration({
          response: request.body.response,
          nickname: request.body.nickname,
          now: clock(),
        });
        if (verified.sessionId !== session.id) {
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
          request.log.warn({ code: error.detail.code }, 'passkey registration rejected');
        }
        throw error;
      });

      const added = await credentials.add(credential);
      if (added === undefined) {
        throw new AppError({
          kind: 'conflict',
          code: 'passkey-already-registered',
          message: 'This passkey is already registered',
        });
      }
      await authEvents({
        kind: 'passkey_added',
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        detail: added.nickname,
      });
      request.log.info({ passkeyId: added.id }, 'passkey added');
      await sendSecurityAlert({
        send: securityAlerts,
        alert: { kind: 'passkey_added', at: clock() },
        log: request.log,
      });
      return reply.code(201).send(toPasskey(added));
    },
  );

  app.patch(
    '/api/auth/passkeys/:id',
    {
      schema: {
        params: passkeyParamsSchema,
        body: passkeyRenameRequestSchema,
        response: { 200: passkeySchema },
      },
    },
    async (request) => {
      const renamed = await credentials.rename({
        id: request.params.id,
        nickname: request.body.nickname,
      });
      if (renamed === undefined) {
        throw passkeyNotFound();
      }
      request.log.info({ passkeyId: renamed.id }, 'passkey renamed');
      return toPasskey(renamed);
    },
  );

  app.delete(
    '/api/auth/passkeys/:id',
    { schema: { params: passkeyParamsSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      assertSteppedUp({ session: sessionOf(request), now: clock() });
      const removal = await credentials.remove(request.params.id);
      switch (removal.outcome) {
        case 'not-found':
          throw passkeyNotFound();
        case 'last-passkey':
          throw new AppError({
            kind: 'conflict',
            code: 'last-passkey',
            message: 'The last passkey cannot be deleted',
          });
        case 'removed':
          await authEvents({
            kind: 'passkey_removed',
            ip: request.ip,
            userAgent: request.headers['user-agent'] ?? null,
            detail: removal.nickname,
          });
          request.log.info({ passkeyId: request.params.id }, 'passkey removed');
          return reply.code(204).send(null);
        default:
          return assertNever(removal);
      }
    },
  );

  done();
};
