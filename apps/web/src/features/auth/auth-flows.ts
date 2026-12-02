import type { ApiClient, ApiError, ApiResult } from '@projectu/core-api-client';
import {
  authenticationOptionsSchema,
  authEventListResponseSchema,
  passkeyListResponseSchema,
  passkeySchema,
  recoveryCodesResponseSchema,
  recoveryCodeStatusResponseSchema,
  registrationOptionsSchema,
  sessionListResponseSchema,
  setupVerifyResponseSchema,
  stepUpResponseSchema,
  type AuthenticationOptions,
  type AuthenticationResponse,
  type AuthEventListResponse,
  type LoginVerifyRequest,
  type Passkey,
  type PasskeyAddVerifyRequest,
  type PasskeyId,
  type PasskeyListResponse,
  type PasskeyRenameRequest,
  type RecoveryCodesResponse,
  type RecoveryCodeStatusResponse,
  type RecoveryPasskeyVerifyRequest,
  type RecoveryRequest,
  type RegistrationOptions,
  type RegistrationResponse,
  type SessionId,
  type SessionListResponse,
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

/**
 * Passkey management of the signed-in owner (Settings → Security). Adding and removing need an
 * open step-up window, so callers run them through `useStepUp`.
 */
export type PasskeyManagement = {
  /** The registered passkeys, oldest first. */
  readonly list: () => Promise<ApiResult<PasskeyListResponse>>;
  /** Registers another passkey: options → passkey prompt → verify. */
  readonly add: (nickname: string) => Promise<FlowResult<Passkey>>;
  readonly rename: (input: {
    readonly id: PasskeyId;
    readonly nickname: string;
  }) => Promise<FlowResult<Passkey>>;
  /** Refused with `last-passkey` for the only remaining passkey. */
  readonly remove: (id: PasskeyId) => Promise<FlowResult<undefined>>;
};

const passkeyPath = (id: PasskeyId): string => `/api/auth/passkeys/${encodeURIComponent(id)}`;

export const createPasskeyManagement = ({
  api,
  ceremonies,
}: {
  api: ApiClient;
  ceremonies: Pick<PasskeyCeremonies, 'createPasskey'>;
}): PasskeyManagement => ({
  list: () => api.get('/api/auth/passkeys', { schema: passkeyListResponseSchema }),

  add: async (nickname) => {
    const options = await api.post('/api/auth/passkeys/options', {
      schema: registrationOptionsSchema,
    });
    if (!options.ok) return options;
    const attestation = await ceremonies.createPasskey(options.data);
    if (!attestation.ok) return attestation;
    return api.post('/api/auth/passkeys/verify', {
      schema: passkeySchema,
      body: { nickname, response: attestation.response } satisfies PasskeyAddVerifyRequest,
    });
  },

  rename: ({ id, nickname }) =>
    api.patch(passkeyPath(id), {
      schema: passkeySchema,
      body: { nickname } satisfies PasskeyRenameRequest,
    }),

  remove: (id) => api.delete(passkeyPath(id), { schema: noContentSchema }),
});

/** Passkey management over the web API client and the browser's WebAuthn. */
export const passkeyManagement = createPasskeyManagement({
  api: apiClient,
  ceremonies: { createPasskey },
});

/** Recovery codes of the signed-in owner (Settings → Security). */
export type RecoveryCodeManagement = {
  /** How many codes of the current batch are still unused. */
  readonly status: () => Promise<ApiResult<RecoveryCodeStatusResponse>>;
  /**
   * Replaces every earlier code with a new batch, answered exactly once. Needs an open step-up
   * window, so callers run it through `useStepUp`.
   */
  readonly regenerate: () => Promise<ApiResult<RecoveryCodesResponse>>;
};

export const createRecoveryCodeManagement = ({
  api,
}: {
  api: ApiClient;
}): RecoveryCodeManagement => ({
  status: () => api.get('/api/auth/recovery-codes', { schema: recoveryCodeStatusResponseSchema }),
  regenerate: () => api.post('/api/auth/recovery-codes', { schema: recoveryCodesResponseSchema }),
});

/** Recovery code management over the web API client. */
export const recoveryCodeManagement = createRecoveryCodeManagement({ api: apiClient });

/** Active sessions of the signed-in owner (Settings → Security). */
export type SessionManagement = {
  /** Every session that can still be used, most recently seen first. */
  readonly list: () => Promise<ApiResult<SessionListResponse>>;
  /**
   * Ends another session. Needs an open step-up window, so callers run it through `useStepUp`.
   * The current session is ended by logging out, not from here.
   */
  readonly revoke: (id: SessionId) => Promise<ApiResult<undefined>>;
};

export const createSessionManagement = ({ api }: { api: ApiClient }): SessionManagement => ({
  list: () => api.get('/api/auth/sessions', { schema: sessionListResponseSchema }),
  revoke: (id) =>
    api.delete(`/api/auth/sessions/${encodeURIComponent(id)}`, { schema: noContentSchema }),
});

/** Session management over the web API client. */
export const sessionManagement = createSessionManagement({ api: apiClient });

/** Ends the owner's own access (SECURITY.md §3 (6)). Neither call needs a step-up. */
export type SignOut = {
  /** Ends the current session only. */
  readonly here: () => Promise<ApiResult<undefined>>;
  /** Ends every session, the current one included. */
  readonly everywhere: () => Promise<ApiResult<undefined>>;
};

export const createSignOut = ({ api }: { api: ApiClient }): SignOut => ({
  here: () => api.post('/api/auth/logout', { schema: noContentSchema }),
  everywhere: () => api.post('/api/auth/logout/everywhere', { schema: noContentSchema }),
});

/** Signing out over the web API client. */
export const signOut = createSignOut({ api: apiClient });

/** Security audit log of the signed-in owner (Settings → Security). */
export type AuthEventLog = {
  /** The most recent entries, newest first; the server caps their number. */
  readonly list: () => Promise<ApiResult<AuthEventListResponse>>;
};

export const createAuthEventLog = ({ api }: { api: ApiClient }): AuthEventLog => ({
  list: () => api.get('/api/auth/events', { schema: authEventListResponseSchema }),
});

/** The security audit log over the web API client. */
export const authEventLog = createAuthEventLog({ api: apiClient });
