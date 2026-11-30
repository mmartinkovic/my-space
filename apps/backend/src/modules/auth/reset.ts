import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import {
  appSettings,
  authEvent,
  recoveryCode,
  session,
  webauthnChallenge,
  webauthnCredential,
} from '../../db/schema/index.ts';

/** How long the setup token printed by `auth:reset` opens setup (SECURITY.md §3 (5)). */
export const resetSetupTokenLifetimeMs = 15 * 60 * 1000;

/** 32 bytes = 43 base64url characters, the same strength the env `SETUP_TOKEN` must have. */
const setupTokenBytes = 32;

const settingsId = 1;

/** SHA-256: the token carries 256 random bits, so a slow password hash is unnecessary. */
export const hashSetupToken = (token: string): Buffer =>
  createHash('sha256').update(token, 'utf8').digest();

export type AuthResetOutcome = {
  /** Shown once to the operator; only its hash is stored. */
  readonly setupToken: string;
  readonly expiresAt: Date;
  readonly removed: {
    readonly passkeys: number;
    readonly recoveryCodes: number;
    readonly sessions: number;
    readonly challenges: number;
  };
};

/**
 * Lockout last resort (SECURITY.md §3 (5)): deletes every passkey, recovery code, session and
 * WebAuthn challenge and stores the hash of a new one-time setup token valid for 15 minutes,
 * replacing any earlier one. One transaction with the settings row locked (the lock setup and
 * passkey deletion take), so a failure changes nothing. `webauthn_user_handle` stays, so a new
 * passkey on a device replaces the old one there.
 */
export const resetAuth = ({
  db,
  now,
}: {
  readonly db: Database;
  readonly now: Date;
}): Promise<AuthResetOutcome> =>
  db.transaction(async (transaction) => {
    const [settings] = await transaction
      .select({ id: appSettings.id })
      .from(appSettings)
      .where(eq(appSettings.id, settingsId))
      .for('update');
    if (settings === undefined) {
      throw new Error('app_settings row missing; run db:migrate first');
    }

    const challenges = await transaction
      .delete(webauthnChallenge)
      .returning({ id: webauthnChallenge.id });
    const sessions = await transaction.delete(session).returning({ id: session.id });
    const passkeys = await transaction
      .delete(webauthnCredential)
      .returning({ id: webauthnCredential.id });
    const recoveryCodes = await transaction.delete(recoveryCode).returning({ id: recoveryCode.id });

    const setupToken = randomBytes(setupTokenBytes).toString('base64url');
    const expiresAt = new Date(now.getTime() + resetSetupTokenLifetimeMs);
    await transaction
      .update(appSettings)
      .set({
        setupTokenHash: hashSetupToken(setupToken),
        setupTokenExpiresAt: expiresAt,
        updatedAt: now,
      })
      .where(eq(appSettings.id, settingsId));

    const removed = {
      passkeys: passkeys.length,
      recoveryCodes: recoveryCodes.length,
      sessions: sessions.length,
      challenges: challenges.length,
    };
    await transaction.insert(authEvent).values({
      kind: 'auth_reset',
      ip: null,
      userAgent: null,
      detail: `removed ${String(removed.passkeys)} passkeys, ${String(removed.recoveryCodes)} recovery codes, ${String(removed.sessions)} sessions`,
    });

    return { setupToken, expiresAt, removed };
  });
