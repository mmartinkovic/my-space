import type { AuthenticationOptions, RegistrationOptions } from '@projectu/core-schemas';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnError,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import { createPasskey, getPasskey } from './passkey-ceremony.ts';

vi.mock(import('@simplewebauthn/browser'), async (importOriginal) => ({
  ...(await importOriginal()),
  browserSupportsWebAuthn: vi.fn(() => true),
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
}));

afterEach(() => {
  vi.resetAllMocks();
  vi.mocked(browserSupportsWebAuthn).mockReturnValue(true);
});

const registrationOptions: RegistrationOptions = {
  challenge: 'Y2hhbGxlbmdl',
  rp: { name: 'My Space', id: 'localhost' },
  user: { id: 'dXNlcg', name: 'owner', displayName: 'Owner' },
  pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
  authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
};

const authenticationOptions: AuthenticationOptions = {
  challenge: 'Y2hhbGxlbmdl',
  rpId: 'localhost',
  userVerification: 'required',
};

const registration: RegistrationResponseJSON = {
  id: 'Y3JlZA',
  rawId: 'Y3JlZA',
  type: 'public-key',
  response: { clientDataJSON: 'e30', attestationObject: 'o2Nm', transports: ['internal'] },
  authenticatorAttachment: 'platform',
  clientExtensionResults: { credProps: { rk: true } },
};

const authentication: AuthenticationResponseJSON = {
  id: 'Y3JlZA',
  rawId: 'Y3JlZA',
  type: 'public-key',
  response: { clientDataJSON: 'e30', authenticatorData: 'YXV0aA', signature: 'c2ln' },
  clientExtensionResults: {},
};

const webAuthnError = (code: WebAuthnError['code'], name: string) =>
  new WebAuthnError({ code, message: code, cause: new DOMException(code, name) });

describe('createPasskey', () => {
  it('passes the server options to the browser and returns the parsed response', async () => {
    vi.mocked(startRegistration).mockResolvedValue(registration);

    const result = await createPasskey(registrationOptions);

    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: registrationOptions });
    expect(result).toEqual({ ok: true, response: registration });
  });

  it('reports a browser without WebAuthn as unsupported without starting a ceremony', async () => {
    vi.mocked(browserSupportsWebAuthn).mockReturnValue(false);

    const result = await createPasskey(registrationOptions);

    expect(result).toEqual({
      ok: false,
      error: { kind: 'ceremony', reason: 'unsupported', cause: undefined },
    });
    expect(startRegistration).not.toHaveBeenCalled();
  });

  it.each([
    {
      thrown: new DOMException(
        'The operation either timed out or was not allowed.',
        'NotAllowedError',
      ),
      reason: 'cancelled',
    },
    {
      thrown: webAuthnError('ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY', 'NotAllowedError'),
      reason: 'cancelled',
    },
    { thrown: webAuthnError('ERROR_CEREMONY_ABORTED', 'AbortError'), reason: 'cancelled' },
    {
      thrown: webAuthnError('ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED', 'InvalidStateError'),
      reason: 'already-registered',
    },
    {
      thrown: webAuthnError(
        'ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT',
        'ConstraintError',
      ),
      reason: 'unsupported',
    },
    {
      thrown: webAuthnError(
        'ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT',
        'ConstraintError',
      ),
      reason: 'unsupported',
    },
    {
      thrown: webAuthnError(
        'ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG',
        'NotSupportedError',
      ),
      reason: 'unsupported',
    },
    {
      thrown: webAuthnError('ERROR_AUTHENTICATOR_GENERAL_ERROR', 'UnknownError'),
      reason: 'failed',
    },
    { thrown: webAuthnError('ERROR_INVALID_RP_ID', 'SecurityError'), reason: 'failed' },
    { thrown: new Error('Registration was not completed'), reason: 'failed' },
  ])('classifies $thrown.name ($thrown.message) as $reason', async ({ thrown, reason }) => {
    vi.mocked(startRegistration).mockRejectedValue(thrown);

    const result = await createPasskey(registrationOptions);

    expect(result).toEqual({ ok: false, error: { kind: 'ceremony', reason, cause: thrown } });
  });

  it('reports a response that breaks the contract as failed', async () => {
    vi.mocked(startRegistration).mockResolvedValue({ ...registration, id: 'not base64url!' });

    const result = await createPasskey(registrationOptions);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.reason).toBe('failed');
    expect(!result.ok && result.error.cause).toBeInstanceOf(ZodError);
  });
});

describe('getPasskey', () => {
  it('passes the server options to the browser and returns the parsed response', async () => {
    vi.mocked(startAuthentication).mockResolvedValue(authentication);

    const result = await getPasskey(authenticationOptions);

    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: authenticationOptions });
    expect(result).toEqual({ ok: true, response: authentication });
  });

  it('classifies a dismissed prompt as cancelled', async () => {
    const thrown = webAuthnError('ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY', 'NotAllowedError');
    vi.mocked(startAuthentication).mockRejectedValue(thrown);

    const result = await getPasskey(authenticationOptions);

    expect(result).toEqual({
      ok: false,
      error: { kind: 'ceremony', reason: 'cancelled', cause: thrown },
    });
  });
});
