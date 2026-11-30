import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { appSettings, webauthnCredential } from '../../db/schema/index.ts';
import { replaceRecoveryCodes } from './recovery-codes.ts';
import { generateUserHandle, type NewCredentialRow } from './webauthn.service.ts';

const settingsId = 1;

export type SetupOutcome = 'completed' | 'already-set-up';

/** Persistence of the one-time setup flow (SECURITY.md §3 (1)). */
export type SetupRepository = {
  /** `true` once any passkey is registered; setup is then closed for good. */
  readonly hasCredentials: () => Promise<boolean>;
  /**
   * `app_settings.webauthn_user_handle`, generated and stored on the first call. Every passkey of
   * the owner shares it.
   */
  readonly userHandle: (now: Date) => Promise<Buffer>;
  /**
   * Stores the first passkey and the recovery code hashes in one transaction. The settings row is
   * locked first, so of two concurrent setups only one finds zero credentials; the other gets
   * `already-set-up` and writes nothing.
   */
  readonly complete: (input: {
    readonly credential: NewCredentialRow;
    readonly recoveryCodeHashes: readonly Buffer[];
  }) => Promise<SetupOutcome>;
};

export const createSetupRepository = (db: Database): SetupRepository => ({
  hasCredentials: async () => {
    const [found] = await db
      .select({ id: webauthnCredential.id })
      .from(webauthnCredential)
      .limit(1);
    return found !== undefined;
  },

  userHandle: async (now) => {
    // Sets the handle only while it is NULL, so concurrent first calls agree on one value.
    const [stored] = await db
      .update(appSettings)
      .set({ webauthnUserHandle: generateUserHandle(), updatedAt: now })
      .where(and(eq(appSettings.id, settingsId), isNull(appSettings.webauthnUserHandle)))
      .returning({ userHandle: appSettings.webauthnUserHandle });
    const [existing] =
      stored === undefined
        ? await db
            .select({ userHandle: appSettings.webauthnUserHandle })
            .from(appSettings)
            .where(eq(appSettings.id, settingsId))
        : [stored];
    if (existing === undefined || existing.userHandle === null) {
      throw new Error('app_settings row missing or without a WebAuthn user handle');
    }
    return existing.userHandle;
  },

  complete: ({ credential, recoveryCodeHashes }) =>
    db.transaction(async (transaction) => {
      await transaction
        .select({ id: appSettings.id })
        .from(appSettings)
        .where(eq(appSettings.id, settingsId))
        .for('update');
      const [registered] = await transaction
        .select({ id: webauthnCredential.id })
        .from(webauthnCredential)
        .limit(1);
      if (registered !== undefined) {
        return 'already-set-up';
      }
      await transaction.insert(webauthnCredential).values(credential);
      await replaceRecoveryCodes(transaction, recoveryCodeHashes);
      return 'completed';
    }),
});
