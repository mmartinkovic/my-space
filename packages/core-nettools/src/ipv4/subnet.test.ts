import { describe, expect, it } from 'vitest';
import {
  classifyIpv4Address,
  describeIpv4Subnet,
  ipv4AddressClassOf,
  parseIpv4Subnet,
} from './subnet.ts';
import type { Ipv4SubnetDetails } from './subnet.ts';

const describeText = (text: string): Ipv4SubnetDetails => {
  const parsed = parseIpv4Subnet(text);
  if (!parsed.ok) {
    throw new Error(`Test input did not parse: ${text} (${parsed.error})`);
  }
  return describeIpv4Subnet(parsed.value);
};

describe('parseIpv4Subnet', () => {
  it.each([
    ['192.168.1.10/24', 0xc0_a8_01_0a, 24],
    ['192.168.1.10/255.255.255.0', 0xc0_a8_01_0a, 24],
    ['192.168.1.10 255.255.255.0', 0xc0_a8_01_0a, 24],
    ['192.168.1.10 24', 0xc0_a8_01_0a, 24],
    ['  10.0.0.1 / 8  ', 0x0a_00_00_01, 8],
    ['0.0.0.0/0', 0, 0],
    ['255.255.255.255/32', 0xff_ff_ff_ff, 32],
  ])('parses %j', (text, address, prefix) => {
    expect(parseIpv4Subnet(text)).toEqual({ ok: true, value: { address, prefix } });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['192.168.1.10', 'missingMask'],
    ['192.168.1.10/', 'missingMask'],
    ['/24', 'invalidFormat'],
    ['192.168.1.10/24/8', 'invalidFormat'],
    ['192.168.1.10 255.255.255.0 x', 'invalidFormat'],
    ['192.168.1.256/24', 'invalidAddress'],
    ['192.168.01.1/24', 'invalidAddress'],
    ['192.168.1/24', 'invalidAddress'],
    ['192.168.1.10/33', 'invalidMask'],
    ['192.168.1.10/024', 'invalidMask'],
    ['192.168.1.10/255.0.255.0', 'invalidMask'],
  ])('rejects %j as %s', (text, error) => {
    expect(parseIpv4Subnet(text)).toEqual({ ok: false, error });
  });
});

describe('describeIpv4Subnet', () => {
  it('/0 covers the whole address space', () => {
    expect(describeText('0.0.0.0/0')).toEqual({
      address: '0.0.0.0',
      prefix: 0,
      network: '0.0.0.0',
      broadcast: '255.255.255.255',
      firstHost: '0.0.0.1',
      lastHost: '255.255.255.254',
      hostCount: 4_294_967_294,
      addressCount: 4_294_967_296,
      mask: '0.0.0.0',
      maskBinary: '00000000.00000000.00000000.00000000',
      wildcard: '255.255.255.255',
      addressBinary: '00000000.00000000.00000000.00000000',
      hostBitsStart: 0,
      addressClass: 'A',
      addressType: 'thisNetwork',
    });
  });

  it('/8', () => {
    expect(describeText('10.20.30.40/8')).toMatchObject({
      network: '10.0.0.0',
      broadcast: '10.255.255.255',
      firstHost: '10.0.0.1',
      lastHost: '10.255.255.254',
      hostCount: 16_777_214,
      addressCount: 16_777_216,
      mask: '255.0.0.0',
      wildcard: '0.255.255.255',
      hostBitsStart: 9,
      addressClass: 'A',
      addressType: 'private',
    });
  });

  it('/24', () => {
    expect(describeText('192.168.1.10/24')).toEqual({
      address: '192.168.1.10',
      prefix: 24,
      network: '192.168.1.0',
      broadcast: '192.168.1.255',
      firstHost: '192.168.1.1',
      lastHost: '192.168.1.254',
      hostCount: 254,
      addressCount: 256,
      mask: '255.255.255.0',
      maskBinary: '11111111.11111111.11111111.00000000',
      wildcard: '0.0.0.255',
      addressBinary: '11000000.10101000.00000001.00001010',
      hostBitsStart: 27,
      addressClass: 'C',
      addressType: 'private',
    });
  });

  it('/20 with host bits inside an octet', () => {
    const details = describeText('172.16.37.200/20');
    expect(details).toMatchObject({
      network: '172.16.32.0',
      broadcast: '172.16.47.255',
      firstHost: '172.16.32.1',
      lastHost: '172.16.47.254',
      hostCount: 4094,
      mask: '255.255.240.0',
      wildcard: '0.0.15.255',
      addressClass: 'B',
    });
    expect(details.maskBinary.slice(0, details.hostBitsStart)).toBe('11111111.11111111.1111');
    expect(details.maskBinary.slice(details.hostBitsStart)).toBe('0000.00000000');
  });

  it('/30', () => {
    expect(describeText('203.0.113.6/30')).toMatchObject({
      network: '203.0.113.4',
      broadcast: '203.0.113.7',
      firstHost: '203.0.113.5',
      lastHost: '203.0.113.6',
      hostCount: 2,
      addressCount: 4,
      mask: '255.255.255.252',
      wildcard: '0.0.0.3',
      addressType: 'documentation',
    });
  });

  it('/31 is a point-to-point link with two hosts and no broadcast', () => {
    expect(describeText('198.51.100.7/31')).toMatchObject({
      network: '198.51.100.6',
      broadcast: null,
      firstHost: '198.51.100.6',
      lastHost: '198.51.100.7',
      hostCount: 2,
      addressCount: 2,
      mask: '255.255.255.254',
      wildcard: '0.0.0.1',
    });
  });

  it('/32 is a single host', () => {
    const details = describeText('8.8.8.8/32');
    expect(details).toMatchObject({
      network: '8.8.8.8',
      broadcast: null,
      firstHost: '8.8.8.8',
      lastHost: '8.8.8.8',
      hostCount: 1,
      addressCount: 1,
      mask: '255.255.255.255',
      wildcard: '0.0.0.0',
      addressType: 'public',
    });
    expect(details.hostBitsStart).toBe(details.maskBinary.length);
  });

  it.each([
    { address: -1, prefix: 24 },
    { address: 0x1_00_00_00_00, prefix: 24 },
    { address: 1.5, prefix: 24 },
    { address: 0, prefix: 33 },
    { address: 0, prefix: -1 },
  ])('throws for out-of-range input %o', (subnet) => {
    expect(() => describeIpv4Subnet(subnet)).toThrow(RangeError);
  });
});

describe('classifyIpv4Address', () => {
  it.each([
    [0x00_00_00_00, 'thisNetwork'],
    [0x00_ff_ff_ff, 'thisNetwork'],
    [0x7f_00_00_01, 'loopback'],
    [0x0a_ff_ff_ff, 'private'],
    [0xac_10_00_00, 'private'],
    [0xac_1f_ff_ff, 'private'],
    [0xac_20_00_00, 'public'],
    [0xac_0f_ff_ff, 'public'],
    [0xc0_a8_00_01, 'private'],
    [0x64_40_00_00, 'cgnat'],
    [0x64_7f_ff_ff, 'cgnat'],
    [0x64_80_00_00, 'public'],
    [0xa9_fe_01_01, 'linkLocal'],
    [0xc0_00_02_01, 'documentation'],
    [0xc6_33_64_01, 'documentation'],
    [0xcb_00_71_01, 'documentation'],
    [0xe0_00_00_01, 'multicast'],
    [0xef_ff_ff_ff, 'multicast'],
    [0xf0_00_00_00, 'reserved'],
    [0xff_ff_ff_fe, 'reserved'],
    [0xff_ff_ff_ff, 'broadcast'],
    [0x01_01_01_01, 'public'],
    [0x08_08_08_08, 'public'],
  ])('%i is %s', (address, type) => {
    expect(classifyIpv4Address(address)).toBe(type);
  });
});

describe('ipv4AddressClassOf', () => {
  it.each([
    [0x00_00_00_00, 'A'],
    [0x7f_ff_ff_ff, 'A'],
    [0x80_00_00_00, 'B'],
    [0xbf_ff_ff_ff, 'B'],
    [0xc0_00_00_00, 'C'],
    [0xdf_ff_ff_ff, 'C'],
    [0xe0_00_00_00, 'D'],
    [0xef_ff_ff_ff, 'D'],
    [0xf0_00_00_00, 'E'],
    [0xff_ff_ff_ff, 'E'],
  ])('%i is class %s', (address, addressClass) => {
    expect(ipv4AddressClassOf(address)).toBe(addressClass);
  });
});
