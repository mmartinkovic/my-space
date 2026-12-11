import { describe, expect, it } from 'vitest';
import {
  formatIpv4Address,
  formatIpv4Binary,
  isIpv4Address,
  parseIpv4Address,
  parseIpv4Prefix,
  prefixToMask,
} from './address.ts';

describe('isIpv4Address', () => {
  it.each(['0.0.0.0', '192.168.1.1', '255.255.255.255', '10.0.0.10'])('accepts %s', (text) => {
    expect(isIpv4Address(text)).toBe(true);
  });

  it.each(['256.0.0.1', '1.2.3', '1.2.3.4.5', '01.2.3.4', '1.2.3.-4', 'a.b.c.d', '', ' 1.2.3.4'])(
    'rejects %j',
    (text) => {
      expect(isIpv4Address(text)).toBe(false);
    },
  );
});

describe('parseIpv4Address', () => {
  it.each([
    ['0.0.0.0', 0],
    ['0.0.0.1', 1],
    ['10.0.0.1', 0x0a_00_00_01],
    ['192.168.1.10', 0xc0_a8_01_0a],
    ['255.255.255.255', 0xff_ff_ff_ff],
  ])('parses %s', (text, value) => {
    expect(parseIpv4Address(text)).toEqual({ ok: true, value });
  });

  it.each([
    ['', 'empty'],
    ['256.1.1.1', 'invalidAddress'],
    ['1.1.1.999', 'invalidAddress'],
    ['1.1.1.1000', 'invalidAddress'],
    ['010.0.0.1', 'invalidAddress'],
    ['10.00.0.1', 'invalidAddress'],
    ['1.2.3', 'invalidAddress'],
    ['1.2.3.4.5', 'invalidAddress'],
    ['1..3.4', 'invalidAddress'],
    ['1.2.3.4 ', 'invalidAddress'],
    ['0x1.2.3.4', 'invalidAddress'],
    ['1e2.0.0.1', 'invalidAddress'],
  ])('rejects %j as %s', (text, error) => {
    expect(parseIpv4Address(text)).toEqual({ ok: false, error });
  });
});

describe('formatIpv4Address / formatIpv4Binary', () => {
  it.each([
    [0, '0.0.0.0', '00000000.00000000.00000000.00000000'],
    [0xc0_a8_01_0a, '192.168.1.10', '11000000.10101000.00000001.00001010'],
    [0xff_ff_ff_ff, '255.255.255.255', '11111111.11111111.11111111.11111111'],
  ])('formats %i', (value, dotted, binary) => {
    expect(formatIpv4Address(value)).toBe(dotted);
    expect(formatIpv4Binary(value)).toBe(binary);
  });
});

describe('prefixToMask', () => {
  it.each([
    [0, 0],
    [1, 0x80_00_00_00],
    [8, 0xff_00_00_00],
    [24, 0xff_ff_ff_00],
    [31, 0xff_ff_ff_fe],
    [32, 0xff_ff_ff_ff],
  ])('/%i', (prefix, mask) => {
    expect(prefixToMask(prefix)).toBe(mask);
  });

  it.each([-1, 33, 1.5, Number.NaN])('throws for %d', (prefix) => {
    expect(() => prefixToMask(prefix)).toThrow(RangeError);
  });
});

describe('parseIpv4Prefix', () => {
  it.each([
    ['0', 0],
    ['/0', 0],
    ['8', 8],
    ['/24', 24],
    ['32', 32],
    ['0.0.0.0', 0],
    ['255.0.0.0', 8],
    ['255.255.240.0', 20],
    ['255.255.255.252', 30],
    ['255.255.255.255', 32],
  ])('parses %s', (text, prefix) => {
    expect(parseIpv4Prefix(text)).toEqual({ ok: true, value: prefix });
  });

  it.each([
    ['', 'empty'],
    ['33', 'invalidMask'],
    ['99', 'invalidMask'],
    ['08', 'invalidMask'],
    ['-1', 'invalidMask'],
    ['//24', 'invalidMask'],
    ['24/', 'invalidMask'],
    ['255.0.255.0', 'invalidMask'],
    ['255.255.255.1', 'invalidMask'],
    ['0.255.255.255', 'invalidMask'],
    ['255.255.256.0', 'invalidMask'],
    ['255.255.255.00', 'invalidMask'],
  ])('rejects %j as %s', (text, error) => {
    expect(parseIpv4Prefix(text)).toEqual({ ok: false, error });
  });
});
