import type { Database } from '../../db/client.ts';
import { authEvent } from '../../db/schema/index.ts';

export type AuthEventKind = (typeof authEvent.$inferInsert)['kind'];

export type AuthEventInput = {
  readonly kind: AuthEventKind;
  /** Client address; `null` for events raised by the CLI. */
  readonly ip: string | null;
  /** `null` for the CLI or requests without the header. */
  readonly userAgent: string | null;
  /** Extra context such as a passkey nickname; never a secret. */
  readonly detail?: string;
};

const userAgentMaxLength = 300;

/** Appends one entry to the security audit log (`auth_event`, append-only). */
export type AuthEventWriter = (event: AuthEventInput) => Promise<void>;

export const createAuthEventWriter =
  (db: Database): AuthEventWriter =>
  async ({ kind, ip, userAgent, detail }) => {
    await db.insert(authEvent).values({
      kind,
      ip,
      userAgent: userAgent?.slice(0, userAgentMaxLength) ?? null,
      detail: detail ?? null,
    });
  };
