import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';

/** The CBOR values a WebAuthn attestation object needs (RFC 8949 major types 0–3 and 5). */
type CborValue = number | string | Uint8Array | ReadonlyMap<CborValue, CborValue>;

const cborHead = (majorType: number, length: number): Buffer => {
  const type = majorType << 5;
  if (length < 24) {
    return Buffer.from([type | length]);
  }
  if (length < 0x100) {
    return Buffer.from([type | 24, length]);
  }
  if (length < 0x10000) {
    const head = Buffer.alloc(3);
    head.writeUInt8(type | 25, 0);
    head.writeUInt16BE(length, 1);
    return head;
  }
  const head = Buffer.alloc(5);
  head.writeUInt8(type | 26, 0);
  head.writeUInt32BE(length, 1);
  return head;
};

/** Minimal deterministic CBOR encoder: small integers, byte/text strings and maps. */
export const encodeCbor = (value: CborValue): Buffer => {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`CBOR encoder supports integers only, got ${String(value)}`);
    }
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  }
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) {
    return Buffer.concat([cborHead(2, value.length), value]);
  }
  const entries = [...value].flatMap(([key, entry]) => [encodeCbor(key), encodeCbor(entry)]);
  return Buffer.concat([cborHead(5, value.size), ...entries]);
};

// Authenticator data flags (WebAuthn §6.1).
const flagUserPresent = 0x01;
const flagUserVerified = 0x04;
const flagBackupEligible = 0x08;
const flagBackedUp = 0x10;
const flagAttestedCredentialData = 0x40;

// COSE key parameters (RFC 9053) for an EC2 P-256 ES256 key.
const coseKty = 1;
const coseAlg = 3;
const coseCrv = -1;
const coseX = -2;
const coseY = -3;
const coseKtyEc2 = 2;
const coseAlgEs256 = -7;
const coseCrvP256 = 1;

const sha256 = (data: Uint8Array | string): Buffer => createHash('sha256').update(data).digest();

const base64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');

export type RegistrationInput = {
  readonly options: PublicKeyCredentialCreationOptionsJSON;
  /** Origin the "browser" reports in `clientDataJSON`. */
  readonly origin: string;
  /** RP ID hashed into the authenticator data; defaults to `options.rp.id`. */
  readonly rpId?: string;
  /** Overrides the challenge the "browser" signs. */
  readonly challenge?: string;
  readonly userVerified?: boolean;
  /** Synced passkey (iCloud Keychain): backup eligible and backed up. */
  readonly backedUp?: boolean;
  readonly transports?: readonly string[];
};

export type AuthenticationInput = {
  readonly options: PublicKeyCredentialRequestOptionsJSON;
  /** Origin the "browser" reports in `clientDataJSON`. */
  readonly origin: string;
  /** RP ID hashed into the authenticator data; defaults to `options.rpId`. */
  readonly rpId?: string;
  /** Overrides the challenge the "browser" signs. */
  readonly challenge?: string;
  readonly userVerified?: boolean;
  readonly backedUp?: boolean;
  /** Sign counter reported in the authenticator data; synced passkeys always report 0. */
  readonly signCount?: number;
};

export type TestAuthenticator = {
  readonly credentialId: Buffer;
  /** COSE-encoded public key, as stored in `webauthn_credential.public_key`. */
  readonly cosePublicKey: Buffer;
  /** Answers registration options like a platform authenticator with `none` attestation. */
  readonly register: (input: RegistrationInput) => RegistrationResponseJSON;
  /**
   * Answers authentication options like a discoverable passkey: an ES256 signature over the
   * authenticator data and the client data hash, plus the user handle seen at registration.
   */
  readonly authenticate: (input: AuthenticationInput) => AuthenticationResponseJSON;
};

/** Software ES256 passkey for tests: produces real, verifiable WebAuthn responses. */
export const createTestAuthenticator = (): TestAuthenticator => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  if (jwk.x === undefined || jwk.y === undefined) {
    throw new Error('P-256 public key without coordinates');
  }
  const cosePublicKey = encodeCbor(
    new Map<CborValue, CborValue>([
      [coseKty, coseKtyEc2],
      [coseAlg, coseAlgEs256],
      [coseCrv, coseCrvP256],
      [coseX, Buffer.from(jwk.x, 'base64url')],
      [coseY, Buffer.from(jwk.y, 'base64url')],
    ]),
  );
  const credentialId = randomBytes(16);
  /** `user.id` of the registration options, returned with every assertion like a real passkey. */
  let userHandle: string | undefined;

  const register = ({
    options,
    origin,
    rpId = options.rp.id ?? '',
    challenge = options.challenge,
    userVerified = true,
    backedUp = false,
    transports = ['internal'],
  }: RegistrationInput): RegistrationResponseJSON => {
    userHandle = options.user.id;
    const clientDataJSON = JSON.stringify({ type: 'webauthn.create', challenge, origin });

    const flags =
      flagUserPresent |
      flagAttestedCredentialData |
      (userVerified ? flagUserVerified : 0) |
      (backedUp ? flagBackupEligible | flagBackedUp : 0);
    const signCount = Buffer.alloc(4);
    const aaguid = Buffer.alloc(16);
    const credentialIdLength = Buffer.alloc(2);
    credentialIdLength.writeUInt16BE(credentialId.length, 0);
    const authenticatorData = Buffer.concat([
      sha256(rpId),
      Buffer.from([flags]),
      signCount,
      aaguid,
      credentialIdLength,
      credentialId,
      cosePublicKey,
    ]);

    const attestationObject = encodeCbor(
      new Map<CborValue, CborValue>([
        ['fmt', 'none'],
        ['attStmt', new Map<CborValue, CborValue>()],
        ['authData', authenticatorData],
      ]),
    );

    return {
      id: base64url(credentialId),
      rawId: base64url(credentialId),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: Buffer.from(clientDataJSON, 'utf8').toString('base64url'),
        attestationObject: base64url(attestationObject),
        transports: [...transports],
      },
    };
  };

  const authenticate = ({
    options,
    origin,
    rpId = options.rpId ?? '',
    challenge = options.challenge,
    userVerified = true,
    backedUp = false,
    signCount = 0,
  }: AuthenticationInput): AuthenticationResponseJSON => {
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.get', challenge, origin }),
      'utf8',
    );

    const flags =
      flagUserPresent |
      (userVerified ? flagUserVerified : 0) |
      (backedUp ? flagBackupEligible | flagBackedUp : 0);
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(signCount, 0);
    const authenticatorData = Buffer.concat([sha256(rpId), Buffer.from([flags]), counter]);
    // ES256 in WebAuthn: ECDSA P-256 over SHA-256, DER-encoded (Node's default for EC keys).
    const signature = sign(
      'sha256',
      Buffer.concat([authenticatorData, sha256(clientDataJSON)]),
      privateKey,
    );

    return {
      id: base64url(credentialId),
      rawId: base64url(credentialId),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: base64url(clientDataJSON),
        authenticatorData: base64url(authenticatorData),
        signature: base64url(signature),
        ...(userHandle === undefined ? {} : { userHandle }),
      },
    };
  };

  return { credentialId, cosePublicKey, register, authenticate };
};
