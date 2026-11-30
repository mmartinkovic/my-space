import { describe, expect, it } from 'vitest';
import {
  authenticationResponseSchema,
  passkeyNicknameSchema,
  registrationResponseSchema,
  setupVerifyResponseSchema,
} from './auth.ts';

const registrationResponse = (transports: readonly string[]) => ({
  id: 'AAEC',
  rawId: 'AAEC',
  type: 'public-key',
  response: { clientDataJSON: 'e30', attestationObject: 'oA', transports },
  clientExtensionResults: {},
});

describe('passkeyNicknameSchema', () => {
  it.each([
    ['iPhone', 'iPhone'],
    ['  Laptop  ', 'Laptop'],
    ['x'.repeat(60), 'x'.repeat(60)],
  ])('accepts %j as %j', (input, expected) => {
    expect(passkeyNicknameSchema.parse(input)).toBe(expected);
  });

  it.each(['', '   ', 'x'.repeat(61)])('rejects %j', (input) => {
    expect(passkeyNicknameSchema.safeParse(input).success).toBe(false);
  });
});

describe('registrationResponseSchema', () => {
  it('keeps known transports and drops unknown ones', () => {
    const parsed = registrationResponseSchema.parse(
      registrationResponse(['internal', 'hybrid', 'teleport']),
    );
    expect(parsed.response.transports).toEqual(['internal', 'hybrid']);
  });

  it('strips extension results it does not know', () => {
    const parsed = registrationResponseSchema.parse({
      ...registrationResponse([]),
      clientExtensionResults: { credProps: { rk: true }, prf: { enabled: true } },
    });
    expect(parsed.clientExtensionResults).toEqual({ credProps: { rk: true } });
  });

  it.each([
    ['a credential type other than public-key', { type: 'password' }],
    ['an id that is not base64url', { id: 'not base64url!' }],
  ])('rejects %s', (_name, change) => {
    expect(
      registrationResponseSchema.safeParse({ ...registrationResponse([]), ...change }).success,
    ).toBe(false);
  });
});

describe('authenticationResponseSchema', () => {
  const assertion = {
    id: 'AAEC',
    rawId: 'AAEC',
    type: 'public-key',
    response: {
      clientDataJSON: 'e30',
      authenticatorData: 'oA',
      signature: 'MEU',
      userHandle: 'AQ',
    },
    clientExtensionResults: { prf: { enabled: true } },
  };

  it('accepts an assertion and strips extension results', () => {
    const parsed = authenticationResponseSchema.parse(assertion);
    expect(parsed.response.userHandle).toBe('AQ');
    expect(parsed.clientExtensionResults).toEqual({});
  });

  it.each([
    ['a missing signature', { response: { clientDataJSON: 'e30', authenticatorData: 'oA' } }],
    ['a credential type other than public-key', { type: 'password' }],
  ])('rejects %s', (_name, change) => {
    expect(authenticationResponseSchema.safeParse({ ...assertion, ...change }).success).toBe(false);
  });
});

describe('setupVerifyResponseSchema', () => {
  const codes = Array.from({ length: 10 }, () => 'ABCD-EFGH-2345-6767');

  it('accepts 10 codes in display form', () => {
    expect(setupVerifyResponseSchema.safeParse({ recoveryCodes: codes }).success).toBe(true);
  });

  it.each([
    ['9 codes', codes.slice(1)],
    ['an ungrouped code', [...codes.slice(1), 'ABCDEFGH23456767']],
    ['a code with 0 or 1', [...codes.slice(1), 'ABCD-EFGH-0123-4567']],
  ])('rejects %s', (_name, recoveryCodes) => {
    expect(setupVerifyResponseSchema.safeParse({ recoveryCodes }).success).toBe(false);
  });
});
