import { and, eq, lt } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { webauthnCredential } from '../../db/schema/index.ts';

export type CredentialRow = typeof webauthnCredential.$inferSelect;

/** Registered passkeys (`webauthn_credential`). */
export type CredentialRepository = {
  /** The passkey with this WebAuthn credential ID (raw bytes); `undefined` when none is registered. */
  readonly findByCredentialId: (credentialId: Buffer) => Promise<CredentialRow | undefined>;
  /**
   * Records a verified assertion: the authenticator's new sign counter, its backup state and the
   * time of use. The write is guarded by the counter rule (the counter must grow, or stay 0 for
   * passkeys that do not count), so of two concurrent assertions with the same counter only one is
   * recorded. `false` = nothing written because the stored counter is already at or beyond it.
   */
  readonly recordUse: (input: {
    readonly id: string;
    readonly signCount: number;
    readonly backedUp: boolean;
    readonly now: Date;
  }) => Promise<boolean>;
};

export const createCredentialRepository = (db: Database): CredentialRepository => ({
  findByCredentialId: async (credentialId) => {
    const [row] = await db
      .select()
      .from(webauthnCredential)
      .where(eq(webauthnCredential.credentialId, credentialId));
    return row;
  },

  recordUse: async ({ id, signCount, backedUp, now }) => {
    const counterAdvances =
      signCount === 0
        ? eq(webauthnCredential.signCount, 0)
        : lt(webauthnCredential.signCount, signCount);
    const updated = await db
      .update(webauthnCredential)
      .set({ signCount, backedUp, lastUsedAt: now })
      .where(and(eq(webauthnCredential.id, id), counterAdvances))
      .returning({ id: webauthnCredential.id });
    return updated.length > 0;
  },
});
