import { describe, expect, it } from 'vitest';
import { formatAmount, isCents, parseAmount, toCents } from './money.ts';

describe('parseAmount', () => {
  it.each([
    ['4', 400],
    ['4.5', 450],
    ['4,5', 450],
    ['4,50', 450],
    ['4.05', 405],
    ['0,01', 1],
    ['0.1', 10],
    ['12', 1_200],
    ['007', 700],
    ['1 234,56', 123_456],
    ['1\u00A0234,56', 123_456],
    ['1\u202F234,56', 123_456],
    ['12 345 678', 1_234_567_800],
    ['1234,56', 123_456],
    ['  4,50 ', 450],
    ['0,29', 29],
    ['1,10', 110],
    ['90071992547409,91', Number.MAX_SAFE_INTEGER],
  ])('parses %j to %d cents', (input, cents) => {
    expect(parseAmount(input)).toEqual({ ok: true, cents });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['abc', 'invalid-format'],
    ['4,', 'invalid-format'],
    [',50', 'invalid-format'],
    ['4,5,0', 'invalid-format'],
    ['4.50.1', 'invalid-format'],
    ['-4', 'invalid-format'],
    ['+4', 'invalid-format'],
    ['4 €', 'invalid-format'],
    ['€4', 'invalid-format'],
    ['1.234,56', 'invalid-format'],
    ['1,234.56', 'invalid-format'],
    ['12 34', 'invalid-format'],
    ['1  234', 'invalid-format'],
    ['1e3', 'invalid-format'],
    ['0x10', 'invalid-format'],
    ['4,5a', 'invalid-format'],
    ['٤', 'invalid-format'],
    ['4,555', 'too-many-decimals'],
    ['1.234', 'too-many-decimals'],
    ['0', 'not-positive'],
    ['0,00', 'not-positive'],
    ['90071992547409,92', 'too-large'],
    ['99999999999999999999', 'too-large'],
  ])('rejects %j as %s', (input, error) => {
    expect(parseAmount(input)).toEqual({ ok: false, error });
  });
});

describe('formatAmount', () => {
  it.each([
    [0, ',', '0,00'],
    [1, ',', '0,01'],
    [10, ',', '0,10'],
    [450, ',', '4,50'],
    [123_456, ',', '1234,56'],
    [123_456, '.', '1234.56'],
    [-5, '.', '-0.05'],
    [-123_456, ',', '-1234,56'],
  ] as const)('formats %d cents with %j as %j', (cents, decimalSeparator, text) => {
    expect(formatAmount({ cents: toCents(cents), decimalSeparator })).toBe(text);
  });

  it.each([1, 99, 450, 123_456, Number.MAX_SAFE_INTEGER])(
    'round-trips %d cents through parseAmount',
    (cents) => {
      const text = formatAmount({ cents: toCents(cents), decimalSeparator: ',' });
      expect(parseAmount(text)).toEqual({ ok: true, cents });
    },
  );
});

describe('toCents', () => {
  it.each([0, 1, -1, Number.MAX_SAFE_INTEGER])('accepts the safe integer %d', (value) => {
    expect(toCents(value)).toBe(value);
    expect(isCents(value)).toBe(true);
  });

  it.each([0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects %d',
    (value) => {
      expect(() => toCents(value)).toThrow(RangeError);
      expect(isCents(value)).toBe(false);
    },
  );
});
