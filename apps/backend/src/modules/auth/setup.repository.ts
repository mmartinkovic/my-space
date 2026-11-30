import { timingSafeEqual } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { appSettings, webauthnCredential } from '../../db/schema/index.ts';
import { replaceRecoveryCodes } from './recovery-codes.ts';
import { hashSetupToken } from './reset.ts';
import { generateUserHandle, type NewCredentialRow } from './webauthn.service.ts';

const settingsId = 1;

/** The token a setup request presents and what it is checked against (SECURITY.md §3 (1, 5)). */
export type SetupTokenCheck = {
  /** `setupToken` of the request body. */
  readonly given: string;
  /** Env `SETUP_TOKEN`; counts only while no reset token is stored. */
  readonly envToken: string | undefined;
  readonly now: Date;
};

/**
 * `closed`: a passkey exists, or no token can open setup (no reset token stored, no env token);
 * `invalid-token`: setup could open, but not with the given token.
 */
export type SetupAccess = 'open' | 'closed' | 'invalid-token';

export type SetupOutcome = 'completed' | Exclude<SetupAccess, 'open'>;

type StoredSetupToken = {
  readonly setupTokenHash: Buffer | null;
  readonly setupTokenExpiresAt: Date | null;
};

const storedSetupTokenColumns = {
  setupTokenHash: appSettings.setupTokenHash,
  setupTokenExpiresAt: appSettings.setupTokenExpiresAt,
};

const settingsRowMissing = () => new Error('app_settings row missing; run db:migrate first');

/** Constant-time over the SHA-256 digests; the digest length is no secret. */
const isSameDigest = (stored: Buffer, given: Buffer) =>
  stored.length === given.length && timingSafeEqual(stored, given);

const accessOf = ({
  credentialExists,
  stored,
  check,
}: {
  readonly credentialExists: boolean;
  readonly stored: StoredSetupToken;
  readonly check: SetupTokenCheck;
}): SetupAccess => {
  if (credentialExists) {
    return 'closed';
  }
  const givenDigest = hashSetupToken(check.given);
  if (stored.setupTokenHash !== null) {
    // A stored reset token is the only key while it is stored, even once it has expired.
    const isValid =
      stored.setupTokenExpiresAt !== null &&
      stored.setupTokenExpiresAt.getTime() > check.now.getTime() &&
      isSameDigest(stored.setupTokenHash, givenDigest);
    return isValid ? 'open' : 'invalid-token';
  }
  if (check.envToken === undefined) {
    return 'closed';
  }
  return isSameDigest(hashSetupToken(check.envToken), givenDigest) ? 'open' : 'invalid-token';
};

/** Persistence of the setup flow (SECURITY.md §3 (1, 5)). */
export type SetupRepository = {
  /**
   * Setup is open while no passkey exists and the given token matches the stored reset token
   * (`auth:reset`, not expired) or — only while none is stored — the env `SETUP_TOKEN`.
   */
  readonly access: (check: SetupTokenCheck) => Promise<SetupAccess>;
  /**
   * `app_settings.webauthn_user_handle`, generated and stored on the first call. Every passkey of
   * the owner shares it.
   */
  readonly userHandle: (now: Date) => Promise<Buffer>;
  /**
   * Stores the first passkey and the recovery code hashes and clears the stored reset token in one
   * transaction. The settings row is locked first and access is checked again under the lock, so of
   * two concurrent setups only one finds zero credentials, and a reset during the ceremony
   * invalidates the token it replaced; a rejected setup writes nothing.
   */
  readonly complete: (input: {
    readonly credential: NewCredentialRow;
    readonly recoveryCodeHashes: readonly Buffer[];
    readonly token: SetupTokenCheck;
  }) => Promise<SetupOutcome>;
};

export const createSetupRepository = (db: Database): SetupRepository => ({
  access: async (check) => {
    const [registered] = await db
      .select({ id: webauthnCredential.id })
      .from(webauthnCredential)
      .limit(1);
    const [stored] = await db
      .select(storedSetupTokenColumns)
      .from(appSettings)
      .where(eq(appSettings.id, settingsId));
    if (stored === undefined) {
      throw settingsRowMissing();
    }
    return accessOf({ credentialExists: registered !== undefined, stored, check });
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

  complete: ({ credential, recoveryCodeHashes, token }) =>
    db.transaction(async (transaction) => {
      const [stored] = await transaction
        .select(storedSetupTokenColumns)
        .from(appSettings)
        .where(eq(appSettings.id, settingsId))
        .for('update');
      if (stored === undefined) {
        throw settingsRowMissing();
      }
      const [registered] = await transaction
        .select({ id: webauthnCredential.id })
        .from(webauthnCredential)
        .limit(1);
      const access = accessOf({ credentialExists: registered !== undefined, stored, check: token });
      if (access !== 'open') {
        return access;
      }
      await transaction.insert(webauthnCredential).values(credential);
      await replaceRecoveryCodes(transaction, recoveryCodeHashes);
      await transaction
        .update(appSettings)
        .set({ setupTokenHash: null, setupTokenExpiresAt: null, updatedAt: token.now })
        .where(eq(appSettings.id, settingsId));
      return 'completed';
    }),
});
