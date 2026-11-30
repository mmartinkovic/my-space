import { randomBytes } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { COSEALG, isoBase64URL } from '@simplewebauthn/server/helpers';
import { z } from 'zod';
import type { webauthnCredential } from '../../db/schema/index.ts';
import { AppError } from '../../errors.ts';
import {
  challengeLifetimeMs,
  type ChallengeKind,
  type ChallengeRepository,
} from './challenge.repository.ts';
import type { CredentialRepository } from './credential.repository.ts';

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

export type VerifiedAuthentication = {
  /** Session the ceremony was started in (step-up); `null` for login. */
  readonly sessionId: string | null;
  /** The passkey that signed: `webauthn_credential.id` and its nickname. */
  readonly credential: { readonly id: string; readonly nickname: string };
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
  /**
   * Issues an authentication challenge and the options for `navigator.credentials.get()`:
   * discoverable credentials (no `allowCredentials`, the authenticator offers the owner's passkeys),
   * user verification required.
   */
  readonly authenticationOptions: (input: {
    readonly sessionId: string | null;
    readonly now: Date;
  }) => Promise<PublicKeyCredentialRequestOptionsJSON>;
  /**
   * Consumes the challenge the response answers, finds the passkey and verifies the assertion
   * against `APP_ORIGIN` and `WEBAUTHN_RP_ID`, then records the new sign counter. Throws 400
   * `challenge-expired` for an unknown, consumed or expired challenge, 400 `unknown-passkey` for a
   * passkey that is not registered and 400 `passkey-verification-failed` for any other rejection,
   * including a sign counter that did not advance.
   */
  readonly verifyAuthentication: (input: {
    readonly response: AuthenticationResponseJSON;
    readonly now: Date;
  }) => Promise<VerifiedAuthentication>;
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

const unknownPasskey = (): AppError =>
  new AppError({
    kind: 'bad-request',
    code: 'unknown-passkey',
    message: 'This passkey is not registered',
  });

/** The challenge bytes the browser signed, read from `clientDataJSON` (untrusted input). */
const answeredChallenge = (clientDataJSON: string): Uint8Array => {
  let clientData: unknown;
  try {
    clientData = JSON.parse(isoBase64URL.toUTF8String(clientDataJSON));
  } catch (error: unknown) {
    throw verificationFailed(error);
  }
  const parsed = clientDataSchema.safeParse(clientData);
  if (!parsed.success) {
    throw verificationFailed(parsed.error);
  }
  return isoBase64URL.toBuffer(parsed.data.challenge);
};

/**
 * Reads the answered challenge and consumes it before anything else is checked, so every
 * verification attempt — successful or not — uses the challenge up.
 */
const consumeAnsweredChallenge = async ({
  challenges,
  kind,
  clientDataJSON,
  now,
}: {
  readonly challenges: ChallengeRepository;
  readonly kind: ChallengeKind;
  readonly clientDataJSON: string;
  readonly now: Date;
}) => {
  const challenge = answeredChallenge(clientDataJSON);
  const consumed = await challenges.consume({ kind, challenge: Buffer.from(challenge), now });
  if (consumed === undefined) {
    throw challengeExpired();
  }
  // Canonical encoding of the consumed bytes, not the client's string.
  return {
    sessionId: consumed.sessionId,
    expectedChallenge: isoBase64URL.fromBuffer(new Uint8Array(challenge)),
  };
};

export const createWebAuthnService = ({
  appOrigin,
  rpId,
  rpName,
  challenges,
  credentials,
}: {
  readonly appOrigin: string;
  readonly rpId: string;
  readonly rpName: string;
  readonly challenges: ChallengeRepository;
  /** Only the lookup and the counter update; managing passkeys is not the ceremony's business. */
  readonly credentials: Pick<CredentialRepository, 'findByCredentialId' | 'recordUse'>;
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
    const { sessionId, expectedChallenge } = await consumeAnsweredChallenge({
      challenges,
      kind: 'registration',
      clientDataJSON: response.response.clientDataJSON,
      now,
    });

    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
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
      sessionId,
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

  authenticationOptions: async ({ sessionId, now }) => {
    const challenge = await challenges.issue({ kind: 'authentication', sessionId, now });
    return generateAuthenticationOptions({
      rpID: rpId,
      challenge: new Uint8Array(challenge),
      timeout: challengeLifetimeMs,
      userVerification: 'required',
    });
  },

  verifyAuthentication: async ({ response, now }) => {
    const { sessionId, expectedChallenge } = await consumeAnsweredChallenge({
      challenges,
      kind: 'authentication',
      clientDataJSON: response.response.clientDataJSON,
      now,
    });

    if (!isoBase64URL.isBase64URL(response.id)) {
      throw verificationFailed(new Error('credential id is not base64url'));
    }
    const stored = await credentials.findByCredentialId(
      Buffer.from(isoBase64URL.toBuffer(response.id)),
    );
    if (stored === undefined) {
      throw unknownPasskey();
    }

    // Rejects a counter that did not grow (0 stays allowed for passkeys that do not count).
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: appOrigin,
      expectedRPID: rpId,
      credential: {
        id: isoBase64URL.fromBuffer(new Uint8Array(stored.credentialId)),
        publicKey: new Uint8Array(stored.publicKey),
        counter: stored.signCount,
        transports: stored.transports,
      },
      requireUserVerification: true,
    }).catch((error: unknown) => {
      throw verificationFailed(error);
    });
    if (!verification.verified) {
      throw verificationFailed(new Error('assertion signature not verified'));
    }

    const recorded = await credentials.recordUse({
      id: stored.id,
      signCount: verification.authenticationInfo.newCounter,
      backedUp: verification.authenticationInfo.credentialBackedUp,
      now,
    });
    if (!recorded) {
      throw verificationFailed(new Error('sign counter did not advance'));
    }
    return { sessionId, credential: { id: stored.id, nickname: stored.nickname } };
  },
});
