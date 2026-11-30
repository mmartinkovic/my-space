import {
  authenticationResponseSchema,
  registrationResponseSchema,
  type AuthenticationOptions,
  type AuthenticationResponse,
  type RegistrationOptions,
  type RegistrationResponse,
} from '@projectu/core-schemas';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnError,
  type WebAuthnErrorCode,
} from '@simplewebauthn/browser';
import type { z } from 'zod';

/** Why the browser's passkey prompt did not produce a usable credential. */
export type CeremonyFailureReason = 'unsupported' | 'cancelled' | 'already-registered' | 'failed';

export type CeremonyFailure = {
  readonly kind: 'ceremony';
  readonly reason: CeremonyFailureReason;
  /** The browser's error, kept for debugging; `undefined` when WebAuthn is missing altogether. */
  readonly cause: unknown;
};

export type CeremonyResult<Response> =
  | { readonly ok: true; readonly response: Response }
  | { readonly ok: false; readonly error: CeremonyFailure };

const unsupportedAuthenticatorCodes: readonly WebAuthnErrorCode[] = [
  'ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT',
  'ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT',
  'ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG',
];

const reasonOf = (error: unknown): CeremonyFailureReason => {
  if (error instanceof WebAuthnError) {
    if (error.code === 'ERROR_CEREMONY_ABORTED') return 'cancelled';
    if (error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') return 'already-registered';
    if (unsupportedAuthenticatorCodes.includes(error.code)) return 'unsupported';
  }
  // The owner dismissed the prompt or it timed out; WebAuthn deliberately does not say which.
  if (error instanceof Error && error.name === 'NotAllowedError') return 'cancelled';
  return 'failed';
};

const failure = (reason: CeremonyFailureReason, cause: unknown) => ({
  ok: false as const,
  error: { kind: 'ceremony' as const, reason, cause },
});

/** Runs one ceremony and parses its result like any other external data. */
const runCeremony = async <Schema extends z.ZodType>({
  start,
  schema,
}: {
  start: () => Promise<unknown>;
  schema: Schema;
}): Promise<CeremonyResult<z.output<Schema>>> => {
  if (!browserSupportsWebAuthn()) {
    return failure('unsupported', undefined);
  }
  let credential: unknown;
  try {
    credential = await start();
  } catch (error: unknown) {
    // Not silent: the classified reason is shown to the owner and the error travels as `cause`.
    return failure(reasonOf(error), error);
  }
  const parsed = schema.safeParse(credential);
  return parsed.success ? { ok: true, response: parsed.data } : failure('failed', parsed.error);
};

/** Registers a new passkey with the options from a `…/options` route (setup, recovery). */
export const createPasskey = (
  options: RegistrationOptions,
): Promise<CeremonyResult<RegistrationResponse>> =>
  runCeremony({
    start: () => startRegistration({ optionsJSON: options }),
    schema: registrationResponseSchema,
  });

/** Signs in with a discoverable passkey using the options from a `…/options` route (login, step-up). */
export const getPasskey = (
  options: AuthenticationOptions,
): Promise<CeremonyResult<AuthenticationResponse>> =>
  runCeremony({
    start: () => startAuthentication({ optionsJSON: options }),
    schema: authenticationResponseSchema,
  });
