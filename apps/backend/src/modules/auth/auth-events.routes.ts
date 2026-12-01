import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { authEventIdSchema, authEventListResponseSchema } from '@projectu/core-schemas';
import type { AuthEventKind, AuthEventReader, AuthEventRow } from './auth-event.ts';

/** Dependencies of the security log route; absent in a process without the `api` role. */
export type AuthEventsRoutesOptions = { readonly authEvents: AuthEventReader };

/** Entries returned by `GET /api/auth/events`; there is no paging. */
export const authEventListLimit = 50;

/**
 * Kinds whose `detail` is the nickname of the passkey involved. Every other `detail` is free-form
 * server text (error codes, session ids, counts) and is not shown to the client.
 */
const passkeyNicknameKinds: ReadonlySet<AuthEventKind> = new Set([
  'setup_completed',
  'login_succeeded',
  'passkey_added',
  'passkey_removed',
]);

const toAuthEvent = (row: AuthEventRow) => ({
  // Parsing gives the id its brand; a database UUID always passes.
  id: authEventIdSchema.parse(row.id),
  kind: row.kind,
  createdAt: row.createdAt.toISOString(),
  ip: row.ip,
  userAgent: row.userAgent,
  passkeyNickname: passkeyNicknameKinds.has(row.kind) ? row.detail : null,
});

/**
 * Recent security events (features/auth.md, settings "Security"). Needs a full session (global
 * auth hook); reading the log is not a sensitive action, so no step-up.
 */
export const authEventsRoutes: FastifyPluginCallbackZod<AuthEventsRoutesOptions> = (
  app,
  { authEvents },
  done,
) => {
  app.get(
    '/api/auth/events',
    { schema: { response: { 200: authEventListResponseSchema } } },
    async () => {
      const rows = await authEvents({ limit: authEventListLimit });
      return { events: rows.map(toAuthEvent) };
    },
  );

  done();
};
