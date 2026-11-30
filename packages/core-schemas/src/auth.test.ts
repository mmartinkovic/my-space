import { describe, expect, it } from 'vitest';
import {
  authenticationResponseSchema,
  passkeyNicknameSchema,
  passkeySchema,
  registrationResponseSchema,
  setupVerifyResponseSchema,
  stepUpResponseSchema,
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

describe('stepUpResponseSchema', () => {
  it('accepts a UTC ISO 8601 timestamp', () => {
    expect(
      stepUpResponseSchema.safeParse({ elevatedUntil: '2026-03-01T12:10:00.000Z' }).success,
    ).toBe(true);
  });

  it.each(['2026-03-01T13:10:00+01:00', '2026-03-01', 'soon'])('rejects %j', (elevatedUntil) => {
    expect(stepUpResponseSchema.safeParse({ elevatedUntil }).success).toBe(false);
  });
});

describe('passkeySchema', () => {
  const passkey = {
    id: '0192f3a4-5b6c-7d8e-9f01-23456789abcd',
    nickname: 'iPhone',
    deviceType: 'multiDevice',
    backedUp: true,
    createdAt: '2026-03-01T12:00:00.000Z',
    lastUsedAt: null,
  };

  it('accepts a passkey that was never used', () => {
    expect(passkeySchema.safeParse(passkey).success).toBe(true);
  });

  it.each([
    ['an id that is not a UUID', { id: 'abc' }],
    ['an unknown device type', { deviceType: 'phone' }],
    ['a timestamp with an offset', { lastUsedAt: '2026-03-01T13:00:00+01:00' }],
  ])('rejects %s', (_name, change) => {
    expect(passkeySchema.safeParse({ ...passkey, ...change }).success).toBe(false);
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
