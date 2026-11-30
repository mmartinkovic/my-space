import { and, asc, eq, lt } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { appSettings, webauthnCredential } from '../../db/schema/index.ts';
import type { NewCredentialRow } from './webauthn.service.ts';

export type CredentialRow = typeof webauthnCredential.$inferSelect;

const settingsId = 1;

/** Outcome of removing a passkey; the last remaining one is never removed. */
export type RemoveCredentialOutcome =
  | { readonly outcome: 'removed'; readonly nickname: string }
  | { readonly outcome: 'not-found' }
  | { readonly outcome: 'last-passkey' };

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
  /** Every registered passkey, oldest first. */
  readonly list: () => Promise<readonly CredentialRow[]>;
  /**
   * `app_settings.webauthn_user_handle`, shared by every passkey of the owner. Throws when setup
   * never stored one: passkeys are only added after setup.
   */
  readonly userHandle: () => Promise<Buffer>;
  /** Stores a verified passkey; `undefined` when its credential ID is already registered. */
  readonly add: (credential: NewCredentialRow) => Promise<CredentialRow | undefined>;
  /** Sets the nickname; `undefined` when no passkey has this id. */
  readonly rename: (input: {
    readonly id: string;
    readonly nickname: string;
  }) => Promise<CredentialRow | undefined>;
  /**
   * Deletes a passkey unless it is the last one. The `app_settings` row is locked first (like
   * setup does), so of two concurrent removals of the last two passkeys only one succeeds.
   */
  readonly remove: (id: string) => Promise<RemoveCredentialOutcome>;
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

  list: () =>
    db
      .select()
      .from(webauthnCredential)
      .orderBy(asc(webauthnCredential.createdAt), asc(webauthnCredential.id)),

  userHandle: async () => {
    const [settings] = await db
      .select({ userHandle: appSettings.webauthnUserHandle })
      .from(appSettings)
      .where(eq(appSettings.id, settingsId));
    if (settings === undefined || settings.userHandle === null) {
      throw new Error('app_settings row missing or without a WebAuthn user handle');
    }
    return settings.userHandle;
  },

  add: async (credential) => {
    const [row] = await db
      .insert(webauthnCredential)
      .values(credential)
      .onConflictDoNothing({ target: webauthnCredential.credentialId })
      .returning();
    return row;
  },

  rename: async ({ id, nickname }) => {
    const [row] = await db
      .update(webauthnCredential)
      .set({ nickname })
      .where(eq(webauthnCredential.id, id))
      .returning();
    return row;
  },

  remove: (id) =>
    db.transaction(async (transaction): Promise<RemoveCredentialOutcome> => {
      await transaction
        .select({ id: appSettings.id })
        .from(appSettings)
        .where(eq(appSettings.id, settingsId))
        .for('update');
      const registered = await transaction
        .select({ id: webauthnCredential.id, nickname: webauthnCredential.nickname })
        .from(webauthnCredential);
      const target = registered.find((credential) => credential.id === id);
      if (target === undefined) {
        return { outcome: 'not-found' };
      }
      if (registered.length === 1) {
        return { outcome: 'last-passkey' };
      }
      await transaction.delete(webauthnCredential).where(eq(webauthnCredential.id, id));
      return { outcome: 'removed', nickname: target.nickname };
    }),
});
