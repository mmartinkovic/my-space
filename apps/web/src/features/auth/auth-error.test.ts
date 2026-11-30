import type { ApiError } from '@projectu/core-api-client';
import { getDictionary } from '@projectu/core-i18n';
import { localeSchema } from '@projectu/core-schemas';
import { describe, expect, it } from 'vitest';
import { authApiErrorCodes, authErrorMessage } from './auth-error.ts';
import type { CeremonyFailureReason } from './passkey-ceremony.ts';

const apiError = (status: number, code: string): ApiError => ({
  kind: 'api',
  status,
  code,
  message: code,
});

const ceremonyReasons: readonly CeremonyFailureReason[] = [
  'unsupported',
  'cancelled',
  'already-registered',
  'failed',
];

describe('authErrorMessage', () => {
  it.each([
    {
      error: apiError(400, 'invalid-recovery-code'),
      sk: 'Kód na obnovu je neplatný alebo už bol použitý.',
      en: 'The recovery code is invalid or has already been used.',
    },
    {
      error: { kind: 'ceremony', reason: 'cancelled', cause: undefined },
      sk: 'Overenie passkey bolo zrušené alebo mu vypršal čas. Skús to znova.',
      en: 'The passkey prompt was cancelled or timed out. Try again.',
    },
    {
      error: { kind: 'network', cause: new TypeError('Failed to fetch') },
      sk: 'Server je nedostupný. Skontroluj pripojenie a skús to znova.',
      en: 'The server cannot be reached. Check your connection and try again.',
    },
    {
      error: { kind: 'invalid-response', status: 502, issues: [] },
      sk: 'Niečo sa pokazilo. Skús to znova.',
      en: 'Something went wrong. Try again.',
    },
    {
      error: apiError(500, 'internal'),
      sk: 'Niečo sa pokazilo. Skús to znova.',
      en: 'Something went wrong. Try again.',
    },
  ] as const)('shows $error.kind $error.code in both languages', ({ error, sk, en }) => {
    expect(authErrorMessage(error, 'sk')).toBe(sk);
    expect(authErrorMessage(error, 'en')).toBe(en);
  });

  describe.each(localeSchema.options)('in %s', (locale) => {
    const { unexpected } = getDictionary(locale).auth.errors;

    it.each(authApiErrorCodes)('gives the API code %s its own text', (code) => {
      const message = authErrorMessage(apiError(400, code), locale);

      expect(message).not.toBe(unexpected);
      expect(message).toBe(getDictionary(locale).auth.errors.api[code]);
    });

    it.each(ceremonyReasons)('gives the prompt failure %s its own text', (reason) => {
      const message = authErrorMessage({ kind: 'ceremony', reason, cause: undefined }, locale);

      expect(message).not.toBe(unexpected);
      expect(message).toBe(getDictionary(locale).auth.errors.ceremony[reason]);
    });
  });

  it('covers every API error text of the dictionary', () => {
    expect([...authApiErrorCodes].sort()).toEqual(
      Object.keys(getDictionary('sk').auth.errors.api).sort(),
    );
  });
});
