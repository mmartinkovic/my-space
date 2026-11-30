import { describe, expect, it } from 'vitest';
import { negotiateLocale } from './negotiate-locale.ts';

describe('negotiateLocale', () => {
  it.each([
    { header: 'sk', expected: 'sk' },
    { header: 'en', expected: 'en' },
    { header: 'en-US', expected: 'en' },
    { header: 'EN-gb', expected: 'en' },
    { header: 'sk-SK,sk;q=0.9,en-US;q=0.8,en;q=0.7', expected: 'sk' },
    { header: 'en-GB,en;q=0.9,sk;q=0.8', expected: 'en' },
    { header: 'sk;q=0.5, en;q=0.8', expected: 'en' },
    { header: 'cs-CZ,cs;q=0.9,en;q=0.8,sk;q=0.7', expected: 'en' },
    { header: 'de, sk;q=0.1', expected: 'sk' },
    { header: 'en;q=1.0, sk;q=1', expected: 'en' },
    { header: 'en ; Q=0.7 , sk;q=0.6', expected: 'en' },
  ] as const)('picks $expected for "$header"', ({ header, expected }) => {
    expect(negotiateLocale(header)).toBe(expected);
  });

  it.each([
    { header: null, case: 'no header' },
    { header: '', case: 'an empty header' },
    { header: 'de-DE,fr;q=0.9', case: 'only unsupported languages' },
    { header: '*', case: 'a wildcard' },
    { header: 'en;q=0', case: 'an excluded language' },
    { header: 'en;q=2', case: 'a weight above 1' },
    { header: 'en;q=abc', case: 'a malformed weight' },
  ])('falls back to sk for $case', ({ header }) => {
    expect(negotiateLocale(header)).toBe('sk');
  });
});
