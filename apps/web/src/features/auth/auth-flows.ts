import type { ApiClient, ApiError } from '@projectu/core-api-client';
import {
  authenticationOptionsSchema,
  registrationOptionsSchema,
  setupVerifyResponseSchema,
  stepUpResponseSchema,
  type AuthenticationOptions,
  type AuthenticationResponse,
  type LoginVerifyRequest,
  type RecoveryPasskeyVerifyRequest,
  type RecoveryRequest,
  type RegistrationOptions,
  type RegistrationResponse,
  type SetupOptionsRequest,
  type SetupVerifyRequest,
  type SetupVerifyResponse,
  type StepUpResponse,
  type StepUpVerifyRequest,
} from '@projectu/core-schemas';
import { z } from 'zod';
import { apiClient } from '../../lib/api-client.ts';
import {
  createPasskey,
  getPasskey,
  type CeremonyFailure,
  type CeremonyResult,
} from './passkey-ceremony.ts';

/** Anything that can stop an auth flow: the API refused, or the passkey prompt failed. */
export type AuthFailure = ApiError | CeremonyFailure;

export type FlowResult<Data> =
  { readonly ok: true; readonly data: Data } | { readonly ok: false; readonly error: AuthFailure };

export type PasskeyCeremonies = {
  readonly createPasskey: (
    options: RegistrationOptions,
  ) => Promise<CeremonyResult<RegistrationResponse>>;
  readonly getPasskey: (
    options: AuthenticationOptions,
  ) => Promise<CeremonyResult<AuthenticationResponse>>;
};

export type AuthFlows = {
  /** Passkey login; on success the browser holds a full session cookie. */
  readonly login: () => Promise<FlowResult<undefined>>;
  /** First passkey (or the one after `auth:reset`); answers the recovery codes, shown once. */
  readonly setup: (input: {
    readonly setupToken: string;
    readonly nickname: string;
  }) => Promise<FlowResult<SetupVerifyResponse>>;
  /** Trades a recovery code for a recovery session, which can only register a passkey. */
  readonly recover: (code: string) => Promise<FlowResult<undefined>>;
  /** Registers a passkey from a recovery session; on success the session is a full one. */
  readonly registerRecoveryPasskey: (nickname: string) => Promise<FlowResult<undefined>>;
  /** Re-confirms the signed-in owner with a passkey; opens the 10-minute step-up window. */
  readonly stepUp: () => Promise<FlowResult<StepUpResponse>>;
};

/** Responses without a body (204). */
const noContentSchema = z.undefined();

/**
 * The browser side of the auth ceremonies (SECURITY.md §3): each flow fetches options, runs the
 * passkey prompt and sends the result back. Failures are returned, never thrown.
 */
export const createAuthFlows = ({
  api,
  ceremonies,
}: {
  api: ApiClient;
  ceremonies: PasskeyCeremonies;
}): AuthFlows => ({
  login: async () => {
    const options = await api.post('/api/auth/login/options', {
      schema: authenticationOptionsSchema,
    });
    if (!options.ok) return options;
    const assertion = await ceremonies.getPasskey(options.data);
    if (!assertion.ok) return assertion;
    return api.post('/api/auth/login/verify', {
      schema: noContentSchema,
      body: { response: assertion.response } satisfies LoginVerifyRequest,
    });
  },

  setup: async ({ setupToken, nickname }) => {
    const options = await api.post('/api/auth/setup/options', {
      schema: registrationOptionsSchema,
      body: { setupToken } satisfies SetupOptionsRequest,
    });
    if (!options.ok) return options;
    const attestation = await ceremonies.createPasskey(options.data);
    if (!attestation.ok) return attestation;
    return api.post('/api/auth/setup/verify', {
      schema: setupVerifyResponseSchema,
      body: { setupToken, nickname, response: attestation.response } satisfies SetupVerifyRequest,
    });
  },

  recover: (code) =>
    api.post('/api/auth/recovery', {
      schema: noContentSchema,
      body: { code } satisfies RecoveryRequest,
    }),

  registerRecoveryPasskey: async (nickname) => {
    const options = await api.post('/api/auth/recovery/passkey/options', {
      schema: registrationOptionsSchema,
    });
    if (!options.ok) return options;
    const attestation = await ceremonies.createPasskey(options.data);
    if (!attestation.ok) return attestation;
    return api.post('/api/auth/recovery/passkey/verify', {
      schema: noContentSchema,
      body: { nickname, response: attestation.response } satisfies RecoveryPasskeyVerifyRequest,
    });
  },

  stepUp: async () => {
    const options = await api.post('/api/auth/step-up/options', {
      schema: authenticationOptionsSchema,
    });
    if (!options.ok) return options;
    const assertion = await ceremonies.getPasskey(options.data);
    if (!assertion.ok) return assertion;
    return api.post('/api/auth/step-up/verify', {
      schema: stepUpResponseSchema,
      body: { response: assertion.response } satisfies StepUpVerifyRequest,
    });
  },
});

/** The flows the auth pages use: the web API client and the browser's WebAuthn. */
export const authFlows = createAuthFlows({
  api: apiClient,
  ceremonies: { createPasskey, getPasskey },
});
