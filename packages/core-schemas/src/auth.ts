import { z } from 'zod';
import { idSchema } from './common.ts';

/** Passkey label chosen by the owner (`webauthn_credential.nickname`). */
export const passkeyNicknameSchema = z.string().trim().min(1).max(60);

/** `webauthn_credential.id`: the server's id of a passkey (not the WebAuthn credential ID). */
export const passkeyIdSchema = idSchema('PasskeyId');

/** `SETUP_TOKEN` as typed by the owner; compared in constant time by the server. */
const setupTokenSchema = z.string().min(1).max(256);

/** Transports defined by WebAuthn Level 3 (`AuthenticatorTransport`). */
export const authenticatorTransports = [
  'usb',
  'nfc',
  'ble',
  'smart-card',
  'hybrid',
  'internal',
] as const;

export type AuthenticatorTransport = (typeof authenticatorTransports)[number];

const isKnownTransport = (value: string): value is AuthenticatorTransport =>
  authenticatorTransports.some((transport) => transport === value);

/**
 * Transports reported by the browser. Unknown values are dropped instead of rejected, so a
 * browser that reports a newer transport can still register a passkey.
 */
const transportsSchema = z
  .array(z.string().max(32))
  .max(16)
  .transform((values) => values.filter(isKnownTransport));

const credentialTypeSchema = z.literal('public-key');

/**
 * `PublicKeyCredential.toJSON()` of `navigator.credentials.create()` (WebAuthn L3
 * `RegistrationResponseJSON`); the server verifies its contents.
 */
export const registrationResponseSchema = z.object({
  id: z.base64url(),
  rawId: z.base64url(),
  type: credentialTypeSchema,
  response: z.object({
    clientDataJSON: z.base64url(),
    attestationObject: z.base64url(),
    authenticatorData: z.base64url().exactOptional(),
    transports: transportsSchema.exactOptional(),
    publicKeyAlgorithm: z.int().exactOptional(),
    publicKey: z.base64url().exactOptional(),
  }),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).exactOptional(),
  clientExtensionResults: z.object({
    credProps: z.object({ rk: z.boolean().exactOptional() }).exactOptional(),
  }),
});

/**
 * `PublicKeyCredential.toJSON()` of `navigator.credentials.get()` (WebAuthn L3
 * `AuthenticationResponseJSON`); the server verifies its contents.
 */
export const authenticationResponseSchema = z.object({
  id: z.base64url(),
  rawId: z.base64url(),
  type: credentialTypeSchema,
  response: z.object({
    clientDataJSON: z.base64url(),
    authenticatorData: z.base64url(),
    signature: z.base64url(),
    userHandle: z.base64url().exactOptional(),
  }),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).exactOptional(),
  clientExtensionResults: z.object({}),
});

const requirementSchema = z.enum(['discouraged', 'preferred', 'required']);

/**
 * Options for `navigator.credentials.create()` (WebAuthn L3
 * `PublicKeyCredentialCreationOptionsJSON`), as the server generates them.
 */
export const registrationOptionsSchema = z.object({
  challenge: z.base64url(),
  rp: z.object({ name: z.string(), id: z.string().exactOptional() }),
  user: z.object({ id: z.base64url(), name: z.string(), displayName: z.string() }),
  pubKeyCredParams: z.array(z.object({ alg: z.int(), type: credentialTypeSchema })),
  timeout: z.int().exactOptional(),
  excludeCredentials: z
    .array(
      z.object({
        id: z.base64url(),
        type: z.string(),
        transports: z.array(z.string()).exactOptional(),
      }),
    )
    .exactOptional(),
  authenticatorSelection: z
    .object({
      authenticatorAttachment: z.enum(['platform', 'cross-platform']).exactOptional(),
      requireResidentKey: z.boolean().exactOptional(),
      residentKey: requirementSchema.exactOptional(),
      userVerification: requirementSchema.exactOptional(),
    })
    .exactOptional(),
  hints: z.array(z.enum(['hybrid', 'security-key', 'client-device'])).exactOptional(),
  attestation: z.enum(['none', 'indirect', 'direct', 'enterprise']).exactOptional(),
  extensions: z.object({ credProps: z.boolean().exactOptional() }).exactOptional(),
});

/**
 * Options for `navigator.credentials.get()` (WebAuthn L3 `PublicKeyCredentialRequestOptionsJSON`),
 * as the server generates them: no `allowCredentials`, the authenticator offers discoverable passkeys.
 */
export const authenticationOptionsSchema = z.object({
  challenge: z.base64url(),
  timeout: z.int().exactOptional(),
  rpId: z.string().exactOptional(),
  userVerification: requirementSchema.exactOptional(),
});

/** `POST /api/auth/login/verify` — finishes the assertion started by `POST /api/auth/login/options`. */
export const loginVerifyRequestSchema = z.object({ response: authenticationResponseSchema });

/** `POST /api/auth/step-up/verify` — finishes the assertion started by `POST /api/auth/step-up/options`. */
export const stepUpVerifyRequestSchema = z.object({ response: authenticationResponseSchema });

/** End of the step-up window (ISO 8601, UTC): sensitive actions are allowed until then. */
export const stepUpResponseSchema = z.object({ elevatedUntil: z.iso.datetime() });

/** `POST /api/auth/setup/options` — starts registering the first passkey. */
export const setupOptionsRequestSchema = z.object({ setupToken: setupTokenSchema });

/** `POST /api/auth/setup/verify` — finishes the registration started by the options request. */
export const setupVerifyRequestSchema = z.object({
  setupToken: setupTokenSchema,
  nickname: passkeyNicknameSchema,
  response: registrationResponseSchema,
});

/** A batch of 10 recovery codes in display form (`ABCD-EFGH-IJKL-MNOP`). */
const recoveryCodeBatchSchema = z
  .array(z.string().regex(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/))
  .length(10);

/** The 10 recovery codes of the first batch, returned exactly once. */
export const setupVerifyResponseSchema = z.object({ recoveryCodes: recoveryCodeBatchSchema });

/**
 * `POST /api/auth/recovery-codes` — the new batch that replaced every earlier code, returned
 * exactly once.
 */
export const recoveryCodesResponseSchema = z.object({ recoveryCodes: recoveryCodeBatchSchema });

/** `GET /api/auth/recovery-codes` — how many codes of the current batch are still unused. */
export const recoveryCodeStatusResponseSchema = z.object({ remaining: z.int().min(0).max(10) });

/**
 * `POST /api/auth/recovery` — a recovery code as the owner typed it; spaces, dashes and case are
 * ignored by the server (features/auth.md).
 */
export const recoveryRequestSchema = z.object({ code: z.string().max(64) });

/** A registered passkey as the settings screen shows it; timestamps are ISO 8601 UTC. */
export const passkeySchema = z.object({
  id: passkeyIdSchema,
  nickname: z.string(),
  /** `multiDevice` = synced passkey (e.g. iCloud Keychain), `singleDevice` = bound to one device. */
  deviceType: z.enum(['singleDevice', 'multiDevice']),
  backedUp: z.boolean(),
  createdAt: z.iso.datetime(),
  /** `null` = never used since registration. */
  lastUsedAt: z.iso.datetime().nullable(),
});

/** `GET /api/auth/passkeys` — oldest first. */
export const passkeyListResponseSchema = z.object({ passkeys: z.array(passkeySchema) });

/** `POST /api/auth/passkeys/verify` — finishes the registration started by `POST /api/auth/passkeys/options`. */
export const passkeyAddVerifyRequestSchema = z.object({
  nickname: passkeyNicknameSchema,
  response: registrationResponseSchema,
});

/**
 * `POST /api/auth/recovery/passkey/verify` — finishes the registration a recovery session started
 * with `POST /api/auth/recovery/passkey/options`; the answer is the new passkey and a full session.
 */
export const recoveryPasskeyVerifyRequestSchema = z.object({
  nickname: passkeyNicknameSchema,
  response: registrationResponseSchema,
});

/** `PATCH /api/auth/passkeys/:id` — renames a passkey. */
export const passkeyRenameRequestSchema = z.object({ nickname: passkeyNicknameSchema });

/** `session.id`: the server's id of a session (never its token). */
export const sessionIdSchema = idSchema('SessionId');

/** An active session as listed to the owner. */
export const sessionSchema = z.object({
  id: sessionIdSchema,
  /** `recovery` = opened with a recovery code; it can only register a passkey. */
  scope: z.enum(['full', 'recovery']),
  clientKind: z.enum(['web', 'native']),
  createdAt: z.iso.datetime(),
  /** Refreshed at most once per hour. */
  lastSeenAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  userAgent: z.string(),
  ip: z.string(),
  /** `true` for the session that made the request. */
  current: z.boolean(),
});

/** `GET /api/auth/sessions` — most recently seen first. */
export const sessionListResponseSchema = z.object({ sessions: z.array(sessionSchema) });

/** `auth_event.id`: one entry of the security audit log. */
export const authEventIdSchema = idSchema('AuthEventId');

/** What a security audit entry records (DATA-MODEL.md `auth_event_kind`). */
export const authEventKinds = [
  'setup_completed',
  'login_succeeded',
  'login_failed',
  'passkey_added',
  'passkey_removed',
  'recovery_code_used',
  'recovery_codes_regenerated',
  'session_revoked',
  'ical_token_rotated',
  'auth_reset',
] as const;

export const authEventKindSchema = z.enum(authEventKinds);

/** One security audit entry as the settings screen shows it. */
export const authEventSchema = z.object({
  id: authEventIdSchema,
  kind: authEventKindSchema,
  createdAt: z.iso.datetime(),
  /** `null` for events raised by the CLI. */
  ip: z.string().nullable(),
  /** `null` for the CLI or requests without the header; at most 300 characters. */
  userAgent: z.string().nullable(),
  /**
   * The passkey the event is about (`setup_completed`, `login_succeeded`, `passkey_added`,
   * `passkey_removed`); `null` for every other kind.
   */
  passkeyNickname: z.string().nullable(),
});

/** `GET /api/auth/events` — the most recent entries, newest first. */
export const authEventListResponseSchema = z.object({ events: z.array(authEventSchema) });

export type RegistrationResponse = z.infer<typeof registrationResponseSchema>;
export type RegistrationOptions = z.infer<typeof registrationOptionsSchema>;
export type AuthenticationResponse = z.infer<typeof authenticationResponseSchema>;
export type AuthenticationOptions = z.infer<typeof authenticationOptionsSchema>;
export type LoginVerifyRequest = z.input<typeof loginVerifyRequestSchema>;
export type StepUpVerifyRequest = z.input<typeof stepUpVerifyRequestSchema>;
export type StepUpResponse = z.infer<typeof stepUpResponseSchema>;
export type SetupOptionsRequest = z.input<typeof setupOptionsRequestSchema>;
export type SetupVerifyRequest = z.input<typeof setupVerifyRequestSchema>;
export type SetupVerifyResponse = z.infer<typeof setupVerifyResponseSchema>;
export type RecoveryRequest = z.input<typeof recoveryRequestSchema>;
export type RecoveryCodesResponse = z.infer<typeof recoveryCodesResponseSchema>;
export type PasskeyId = z.infer<typeof passkeyIdSchema>;
export type Passkey = z.infer<typeof passkeySchema>;
export type PasskeyListResponse = z.infer<typeof passkeyListResponseSchema>;
export type PasskeyAddVerifyRequest = z.input<typeof passkeyAddVerifyRequestSchema>;
export type RecoveryPasskeyVerifyRequest = z.input<typeof recoveryPasskeyVerifyRequestSchema>;
export type PasskeyRenameRequest = z.input<typeof passkeyRenameRequestSchema>;
export type SessionId = z.infer<typeof sessionIdSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type SessionListResponse = z.infer<typeof sessionListResponseSchema>;
export type RecoveryCodeStatusResponse = z.infer<typeof recoveryCodeStatusResponseSchema>;
export type AuthEventId = z.infer<typeof authEventIdSchema>;
export type AuthEventKind = z.infer<typeof authEventKindSchema>;
export type AuthEvent = z.infer<typeof authEventSchema>;
export type AuthEventListResponse = z.infer<typeof authEventListResponseSchema>;
