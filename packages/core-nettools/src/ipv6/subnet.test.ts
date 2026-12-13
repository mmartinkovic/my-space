import { describe, expect, it } from 'vitest';
import { parseIpv6Address } from './address.ts';
import { classifyIpv6Address, describeIpv6Subnet, parseIpv6Subnet } from './subnet.ts';
import type { Ipv6SubnetDetails } from './subnet.ts';

const describeText = (text: string): Ipv6SubnetDetails => {
  const parsed = parseIpv6Subnet(text);
  if (!parsed.ok) {
    throw new Error(`Test input did not parse: ${text} (${parsed.error})`);
  }
  return describeIpv6Subnet(parsed.value);
};

describe('parseIpv6Subnet', () => {
  it.each([
    ['2001:db8::1/64', 0x2001_0db8_0000_0000_0000_0000_0000_0001n, 64],
    ['  ::1 / 128  ', 1n, 128],
    ['::1 128', 1n, 128],
    ['::/0', 0n, 0],
    ['::ffff:192.0.2.1/96', 0xffff_c000_0201n, 96],
  ])('parses %j', (text, address, prefix) => {
    expect(parseIpv6Subnet(text)).toEqual({ ok: true, value: { address, prefix } });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['2001:db8::1', 'missingPrefix'],
    ['2001:db8::1/', 'missingPrefix'],
    ['/64', 'invalidFormat'],
    ['2001:db8::1/64/8', 'invalidFormat'],
    ['2001:db8::1/64 x', 'invalidFormat'],
    ['2001:db8::g/64', 'invalidAddress'],
    ['192.168.1.1/24', 'invalidAddress'],
    ['2001:db8::1/129', 'invalidPrefix'],
    ['2001:db8::1/064', 'invalidPrefix'],
  ])('rejects %j as %s', (text, error) => {
    expect(parseIpv6Subnet(text)).toEqual({ ok: false, error });
  });
});

describe('describeIpv6Subnet', () => {
  it('/48 site prefix', () => {
    expect(describeText('2001:DB8:ABCD:12::1/48')).toEqual({
      addressFull: '2001:0db8:abcd:0012:0000:0000:0000:0001',
      addressCompressed: '2001:db8:abcd:12::1',
      prefix: 48,
      networkPrefix: '2001:db8:abcd::/48',
      firstAddress: '2001:db8:abcd::',
      lastAddress: '2001:db8:abcd:ffff:ffff:ffff:ffff:ffff',
      subnet64Count: 65_536n,
      addressType: 'documentation',
    });
  });

  it.each([
    ['::1/0', '::/0', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 18_446_744_073_709_551_616n],
    ['2a00:1450::1/32', '2a00:1450::/32', '2a00:1450:ffff:ffff:ffff:ffff:ffff:ffff', 1n << 32n],
    ['fd12:3456:789a:1::5/60', 'fd12:3456:789a::/60', 'fd12:3456:789a:f:ffff:ffff:ffff:ffff', 16n],
    ['fe80::abcd/64', 'fe80::/64', 'fe80::ffff:ffff:ffff:ffff', 1n],
    ['2001:db8::abcd/65', '2001:db8::/65', '2001:db8::7fff:ffff:ffff:ffff', 0n],
    ['2001:db8::5/127', '2001:db8::4/127', '2001:db8::5', 0n],
    ['::1/128', '::1/128', '::1', 0n],
    ['::ffff:192.0.2.77/120', '::ffff:192.0.2.0/120', '::ffff:192.0.2.255', 0n],
  ])('%s', (text, networkPrefix, lastAddress, subnet64Count) => {
    expect(describeText(text)).toMatchObject({
      networkPrefix,
      firstAddress: networkPrefix.split('/')[0],
      lastAddress,
      subnet64Count,
    });
  });

  it.each([
    { address: -1n, prefix: 64 },
    { address: 1n << 128n, prefix: 64 },
    { address: 0n, prefix: 129 },
    { address: 0n, prefix: -1 },
  ])('throws for out-of-range input %o', (subnet) => {
    expect(() => describeIpv6Subnet(subnet)).toThrow(RangeError);
  });
});

describe('classifyIpv6Address', () => {
  it.each([
    ['::', 'unspecified'],
    ['::1', 'loopback'],
    ['::2', 'reserved'],
    ['::ffff:192.0.2.1', 'ipv4Mapped'],
    ['::fffe:192.0.2.1', 'reserved'],
    ['::1:0:0:0', 'reserved'],
    ['1fff:ffff::', 'reserved'],
    ['2000::', 'globalUnicast'],
    ['2001:db7:ffff::', 'globalUnicast'],
    ['2001:db8::', 'documentation'],
    ['2001:db8:ffff:ffff:ffff:ffff:ffff:ffff', 'documentation'],
    ['2001:db9::', 'globalUnicast'],
    ['3ffe:ffff::', 'globalUnicast'],
    ['3fff::', 'documentation'],
    ['3fff:fff:ffff::', 'documentation'],
    ['3fff:1000::', 'globalUnicast'],
    ['4000::', 'reserved'],
    ['fbff::', 'reserved'],
    ['fc00::', 'uniqueLocal'],
    ['fdff:ffff::1', 'uniqueLocal'],
    ['fe00::', 'reserved'],
    ['fe80::1', 'linkLocal'],
    ['febf:ffff::', 'linkLocal'],
    ['fec0::', 'reserved'],
    ['ff02::1', 'multicast'],
    ['ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'multicast'],
  ])('%s is %s', (text, type) => {
    const parsed = parseIpv6Address(text);
    expect(parsed.ok && classifyIpv6Address(parsed.value)).toBe(type);
  });
});
