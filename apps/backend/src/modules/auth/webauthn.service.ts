import { randomBytes } from 'node:crypto';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { COSEALG, isoBase64URL } from '@simplewebauthn/server/helpers';
import { z } from 'zod';
import type { webauthnCredential } from '../../db/schema/index.ts';
import { AppError } from '../../errors.ts';
import { challengeLifetimeMs, type ChallengeRepository } from './challenge.repository.ts';

/** ES256 (every platform authenticator) and RS256 (Windows Hello); nothing else is offered. */
export const supportedAlgorithmIds: readonly number[] = [COSEALG.ES256, COSEALG.RS256];

const userHandleBytes = 32;

type CredentialInsert = typeof webauthnCredential.$inferInsert;

/** A verified passkey, ready to be inserted into `webauthn_credential`. */
export type NewCredentialRow = Required<
  Pick<
    CredentialInsert,
    | 'credentialId'
    | 'publicKey'
    | 'signCount'
    | 'transports'
    | 'deviceType'
    | 'backedUp'
    | 'nickname'
    | 'createdAt'
  >
>;

export type VerifiedRegistration = {
  /** Session the ceremony was started in (step-up, recovery); `null` for setup. */
  readonly sessionId: string | null;
  readonly credential: NewCredentialRow;
};

export type WebAuthnService = {
  /**
   * Issues a registration challenge and the options for `navigator.credentials.create()`:
   * discoverable credential, user verification required, no attestation.
   */
  readonly registrationOptions: (input: {
    /** `app_settings.webauthn_user_handle`: the same for every passkey of the owner. */
    readonly userHandle: Uint8Array;
    /** Already registered passkeys, so an authenticator does not register twice. */
    readonly excludeCredentialIds: readonly Uint8Array[];
    readonly sessionId: string | null;
    readonly now: Date;
  }) => Promise<PublicKeyCredentialCreationOptionsJSON>;
  /**
   * Consumes the challenge the response answers and verifies the attestation against
   * `APP_ORIGIN` and `WEBAUTHN_RP_ID`. Throws 400 `challenge-expired` for an unknown, consumed or
   * expired challenge and 400 `passkey-verification-failed` for any other rejected response.
   */
  readonly verifyRegistration: (input: {
    readonly response: RegistrationResponseJSON;
    readonly nickname: string;
    readonly now: Date;
  }) => Promise<VerifiedRegistration>;
};

/** Random, stable WebAuthn user handle; contains nothing personal (generated once at setup). */
export const generateUserHandle = (): Buffer => randomBytes(userHandleBytes);

const clientDataSchema = z.object({ challenge: z.base64url() });

const verificationFailed = (cause: unknown): AppError =>
  new AppError(
    {
      kind: 'bad-request',
      code: 'passkey-verification-failed',
      message: 'The passkey response could not be verified',
    },
    { cause },
  );

const challengeExpired = (): AppError =>
  new AppError({
    kind: 'bad-request',
    code: 'challenge-expired',
    message: 'The challenge has expired; start again',
  });

/** The challenge bytes the browser signed, read from `clientDataJSON` (untrusted input). */
const answeredChallenge = (response: RegistrationResponseJSON): Uint8Array => {
  let clientData: unknown;
  try {
    clientData = JSON.parse(isoBase64URL.toUTF8String(response.response.clientDataJSON));
  } catch (error: unknown) {
    throw verificationFailed(error);
  }
  const parsed = clientDataSchema.safeParse(clientData);
  if (!parsed.success) {
    throw verificationFailed(parsed.error);
  }
  return isoBase64URL.toBuffer(parsed.data.challenge);
};

export const createWebAuthnService = ({
  appOrigin,
  rpId,
  rpName,
  challenges,
}: {
  readonly appOrigin: string;
  readonly rpId: string;
  readonly rpName: string;
  readonly challenges: ChallengeRepository;
}): WebAuthnService => ({
  registrationOptions: async ({ userHandle, excludeCredentialIds, sessionId, now }) => {
    const challenge = await challenges.issue({ kind: 'registration', sessionId, now });
    return generateRegistrationOptions({
      rpName,
      rpID: rpId,
      // Single owner: the passkey is labelled with the app name, no personal data.
      userName: rpName,
      userDisplayName: rpName,
      userID: new Uint8Array(userHandle),
      challenge: new Uint8Array(challenge),
      timeout: challengeLifetimeMs,
      attestationType: 'none',
      excludeCredentials: excludeCredentialIds.map((id) => ({
        id: isoBase64URL.fromBuffer(new Uint8Array(id)),
      })),
      authenticatorSelection: {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'required',
      },
      supportedAlgorithmIDs: [...supportedAlgorithmIds],
    });
  },

  verifyRegistration: async ({ response, nickname, now }) => {
    const challenge = answeredChallenge(response);
    const consumed = await challenges.consume({
      kind: 'registration',
      challenge: Buffer.from(challenge),
      now,
    });
    if (consumed === undefined) {
      throw challengeExpired();
    }

    const verification = await verifyRegistrationResponse({
      response,
      // Canonical encoding of the consumed bytes, not the client's string.
      expectedChallenge: isoBase64URL.fromBuffer(new Uint8Array(challenge)),
      expectedOrigin: appOrigin,
      expectedRPID: rpId,
      requireUserPresence: true,
      requireUserVerification: true,
      supportedAlgorithmIDs: [...supportedAlgorithmIds],
    }).catch((error: unknown) => {
      throw verificationFailed(error);
    });
    if (!verification.verified) {
      throw verificationFailed(new Error('registration response not verified'));
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    return {
      sessionId: consumed.sessionId,
      credential: {
        credentialId: Buffer.from(isoBase64URL.toBuffer(credential.id)),
        publicKey: Buffer.from(credential.publicKey),
        signCount: credential.counter,
        transports: credential.transports ?? [],
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        nickname,
        createdAt: now,
      },
    };
  },
});
