import { describe, expect, it } from 'vitest';
import {
  formatIpv6Compressed,
  formatIpv6Full,
  ipv6PrefixToMask,
  ipv6ReverseName,
  parseIpv6Address,
  parseIpv6Prefix,
} from './address.ts';

const allOnes = 0xffff_ffff_ffff_ffff_ffff_ffff_ffff_ffffn;

const parse = (text: string): bigint => {
  const parsed = parseIpv6Address(text);
  if (!parsed.ok) {
    throw new Error(`Test input did not parse: ${text} (${parsed.error})`);
  }
  return parsed.value;
};

describe('parseIpv6Address', () => {
  it.each([
    ['::', 0n],
    ['::1', 1n],
    ['1::', 0x1_0000_0000_0000_0000_0000_0000_0000n],
    ['0:0:0:0:0:0:0:1', 1n],
    ['2001:db8::1', 0x2001_0db8_0000_0000_0000_0000_0000_0001n],
    ['2001:0DB8:0000:0000:0000:0000:0000:0001', 0x2001_0db8_0000_0000_0000_0000_0000_0001n],
    ['1:2:3:4:5:6:7:8', 0x0001_0002_0003_0004_0005_0006_0007_0008n],
    ['1:2:3::5:6:7:8', 0x0001_0002_0003_0000_0005_0006_0007_0008n],
    ['::2:3:4:5:6:7:8', 0x0000_0002_0003_0004_0005_0006_0007_0008n],
    ['1:2:3:4:5:6:7::', 0x0001_0002_0003_0004_0005_0006_0007_0000n],
    ['::ffff:192.0.2.1', 0xffff_c000_0201n],
    ['::FFFF:c000:201', 0xffff_c000_0201n],
    ['0:0:0:0:0:ffff:192.0.2.1', 0xffff_c000_0201n],
    ['64:ff9b::192.0.2.33', 0x0064_ff9b_0000_0000_0000_0000_c000_0221n],
    ['ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', allOnes],
  ])('parses %s', (text, value) => {
    expect(parseIpv6Address(text)).toEqual({ ok: true, value });
  });

  it.each([
    ['', 'empty'],
    [':', 'invalidAddress'],
    [':::', 'invalidAddress'],
    ['::::', 'invalidAddress'],
    ['1::2::3', 'invalidAddress'],
    ['1:2:3:4:5:6:7', 'invalidAddress'],
    ['1:2:3:4:5:6:7:8:9', 'invalidAddress'],
    ['1:2:3:4::5:6:7:8', 'invalidAddress'],
    ['1:2:3:4:5:6:7:8::', 'invalidAddress'],
    [':1:2:3:4:5:6:7', 'invalidAddress'],
    ['1:2:3:4:5:6:7:', 'invalidAddress'],
    [':1::2', 'invalidAddress'],
    ['2001:db8::12345', 'invalidAddress'],
    ['2001:db8::g', 'invalidAddress'],
    ['2001:db8::-1', 'invalidAddress'],
    ['2001:db8::0x1', 'invalidAddress'],
    ['fe80::1%eth0', 'invalidAddress'],
    ['[::1]', 'invalidAddress'],
    ['::1 ', 'invalidAddress'],
    ['192.0.2.1', 'invalidAddress'],
    ['::ffff:192.0.2', 'invalidAddress'],
    ['::ffff:192.0.2.256', 'invalidAddress'],
    ['::ffff:192.0.02.1', 'invalidAddress'],
    ['::192.0.2.1:1', 'invalidAddress'],
    ['192.0.2.1::', 'invalidAddress'],
    ['1:2:3:4:5:6:7:192.0.2.1', 'invalidAddress'],
  ])('rejects %j as %s', (text, error) => {
    expect(parseIpv6Address(text)).toEqual({ ok: false, error });
  });
});

describe('parseIpv6Prefix', () => {
  it.each([
    ['0', 0],
    ['/0', 0],
    ['64', 64],
    ['/64', 64],
    ['128', 128],
  ])('parses %s', (text, prefix) => {
    expect(parseIpv6Prefix(text)).toEqual({ ok: true, value: prefix });
  });

  it.each([
    ['', 'empty'],
    ['/', 'invalidPrefix'],
    ['129', 'invalidPrefix'],
    ['1000', 'invalidPrefix'],
    ['064', 'invalidPrefix'],
    ['-1', 'invalidPrefix'],
    ['//64', 'invalidPrefix'],
    ['6.4', 'invalidPrefix'],
    ['ffff::', 'invalidPrefix'],
  ])('rejects %j as %s', (text, error) => {
    expect(parseIpv6Prefix(text)).toEqual({ ok: false, error });
  });
});

describe('ipv6PrefixToMask', () => {
  it.each([
    [0, 0n],
    [1, 1n << 127n],
    [64, 0xffff_ffff_ffff_ffff_0000_0000_0000_0000n],
    [127, allOnes - 1n],
    [128, allOnes],
  ])('/%i', (prefix, mask) => {
    expect(ipv6PrefixToMask(prefix)).toBe(mask);
  });

  it.each([-1, 129, 1.5, Number.NaN])('throws for %d', (prefix) => {
    expect(() => ipv6PrefixToMask(prefix)).toThrow(RangeError);
  });
});

describe('formatIpv6Full', () => {
  it.each([
    ['::', '0000:0000:0000:0000:0000:0000:0000:0000'],
    ['::1', '0000:0000:0000:0000:0000:0000:0000:0001'],
    ['2001:DB8:a::42', '2001:0db8:000a:0000:0000:0000:0000:0042'],
    ['::ffff:192.0.2.1', '0000:0000:0000:0000:0000:ffff:c000:0201'],
  ])('%s', (text, full) => {
    expect(formatIpv6Full(parse(text))).toBe(full);
  });
});

describe('formatIpv6Compressed', () => {
  it.each([
    ['all zeros', '0:0:0:0:0:0:0:0', '::'],
    ['loopback', '0:0:0:0:0:0:0:1', '::1'],
    ['run at the end', '2001:db8:0:0:0:0:0:0', '2001:db8::'],
    ['run at the start', '0:0:0:4:5:6:7:8', '::4:5:6:7:8'],
    ['leading zeros dropped, inner and trailing kept', '2001:0db8:0100::0010', '2001:db8:100::10'],
    ['lower case', '2001:DB8::ABCD', '2001:db8::abcd'],
    ['longest run wins', '2001:0:0:1:0:0:0:1', '2001:0:0:1::1'],
    ['first of equal runs wins', '2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'],
    ['a single zero group stays', '2001:db8::1:1:1:1:1', '2001:db8:0:1:1:1:1:1'],
    ['single zero group at the start', '::2:3:4:5:6:7:8', '0:2:3:4:5:6:7:8'],
    ['single zero group at the end', '1:2:3:4:5:6:7::', '1:2:3:4:5:6:7:0'],
    ['no zero group', '1:2:3:4:5:6:7:8', '1:2:3:4:5:6:7:8'],
    ['IPv4-mapped keeps the dotted quad', '::ffff:c000:201', '::ffff:192.0.2.1'],
    ['IPv4-mapped 255.255.255.255', '::ffff:ffff:ffff', '::ffff:255.255.255.255'],
    ['IPv4-mapped 0.0.0.0', '::ffff:0:0', '::ffff:0.0.0.0'],
    ['other low 32 bits stay hex', '64:ff9b::192.0.2.33', '64:ff9b::c000:221'],
  ])('%s', (_rule, text, compressed) => {
    expect(formatIpv6Compressed(parse(text))).toBe(compressed);
    expect(parse(compressed)).toBe(parse(text));
  });

  it('round-trips every pattern of zero and non-zero groups', () => {
    for (let pattern = 0; pattern < 256; pattern += 1) {
      const groups = Array.from(pattern.toString(2).padStart(8, '0'));
      const address = BigInt(`0x${groups.map((group) => group.padStart(4, '0')).join('')}`);
      const compressed = formatIpv6Compressed(address);
      expect(parse(compressed)).toBe(address);
      expect(compressed.includes('::')).toBe(groups.join('').includes('00'));
    }
  });
});

describe('ipv6ReverseName', () => {
  it.each([
    [
      '2001:db8::567:89ab',
      'b.a.9.8.7.6.5.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa',
    ],
    ['::1', '1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.ip6.arpa'],
  ])('%s', (text, name) => {
    expect(ipv6ReverseName(parse(text))).toBe(name);
  });
});

describe('out-of-range addresses', () => {
  it.each([-1n, allOnes + 1n])('%s throws in every formatter', (address) => {
    expect(() => formatIpv6Full(address)).toThrow(RangeError);
    expect(() => formatIpv6Compressed(address)).toThrow(RangeError);
    expect(() => ipv6ReverseName(address)).toThrow(RangeError);
  });
});
