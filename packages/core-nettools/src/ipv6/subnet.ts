import {
  formatIpv6Compressed,
  formatIpv6Full,
  ipv6PrefixToMask,
  isIpv4MappedAddress,
  parseIpv6Address,
  parseIpv6Prefix,
} from './address.ts';
import type { Ipv6ParseResult } from './address.ts';

/** An address together with the prefix length of its subnet. */
export type Ipv6Subnet = {
  /** Unsigned 128-bit value of the entered address (any address inside the subnet). */
  address: bigint;
  /** 0-128. */
  prefix: number;
};

export const ipv6AddressTypes = [
  'unspecified',
  'loopback',
  'ipv4Mapped',
  'documentation',
  'uniqueLocal',
  'linkLocal',
  'multicast',
  'globalUnicast',
  'reserved',
] as const;

/** Range an address belongs to; `reserved` when it is in none of the named ones. */
export type Ipv6AddressType = (typeof ipv6AddressTypes)[number];

export type Ipv6SubnetDetails = {
  /** Entered address, eight groups of four digits. */
  addressFull: string;
  /** Entered address in the canonical form of RFC 5952. */
  addressCompressed: string;
  prefix: number;
  /** Network with its prefix length, e.g. `2001:db8::/32`. */
  networkPrefix: string;
  /** First and last address of the subnet, compressed. IPv6 has no broadcast address. */
  firstAddress: string;
  lastAddress: string;
  /** Number of whole /64 subnets: 2^(64 - prefix), 0 for prefixes longer than /64. */
  subnet64Count: bigint;
  addressType: Ipv6AddressType;
};

type Ipv6Range = { base: bigint; prefix: number; type: Ipv6AddressType };

const topBits = (firstTwoGroups: bigint): bigint => firstTwoGroups << 96n;

/** Ranges the calculator names besides IPv4-mapped; first match wins. */
const namedRanges: readonly Ipv6Range[] = [
  { base: 0n, prefix: 128, type: 'unspecified' },
  { base: 1n, prefix: 128, type: 'loopback' },
  { base: topBits(0x2001_0db8n), prefix: 32, type: 'documentation' },
  { base: topBits(0x3fff_0000n), prefix: 20, type: 'documentation' },
  { base: topBits(0xfc00_0000n), prefix: 7, type: 'uniqueLocal' },
  { base: topBits(0xfe80_0000n), prefix: 10, type: 'linkLocal' },
  { base: topBits(0xff00_0000n), prefix: 8, type: 'multicast' },
  { base: topBits(0x2000_0000n), prefix: 3, type: 'globalUnicast' },
];

const networkOf = ({ address, prefix }: Ipv6Subnet): bigint => address & ipv6PrefixToMask(prefix);

export const classifyIpv6Address = (address: bigint): Ipv6AddressType => {
  if (isIpv4MappedAddress(address)) {
    return 'ipv4Mapped';
  }
  const range = namedRanges.find(({ base, prefix }) => networkOf({ address, prefix }) === base);
  return range?.type ?? 'reserved';
};

/**
 * Parses `address/prefix` or the same two parts separated by whitespace, e.g.
 * `2001:db8::1/64`. Surrounding whitespace is ignored.
 */
export const parseIpv6Subnet = (text: string): Ipv6ParseResult<Ipv6Subnet> => {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: false, error: 'empty' };
  }
  const parts = trimmed.split(/\s*\/\s*|\s+/);
  const [addressText, prefixText] = parts;
  if (addressText === undefined || addressText === '' || parts.length > 2) {
    return { ok: false, error: 'invalidFormat' };
  }
  const address = parseIpv6Address(addressText);
  if (!address.ok) {
    return address;
  }
  if (prefixText === undefined || prefixText === '') {
    return { ok: false, error: 'missingPrefix' };
  }
  const prefix = parseIpv6Prefix(prefixText);
  return prefix.ok ? { ok: true, value: { address: address.value, prefix: prefix.value } } : prefix;
};

/**
 * Everything the IPv6 calculator shows for an address and prefix.
 *
 * @throws RangeError when the address is not an unsigned 128-bit value or the prefix is not
 * an integer from 0 to 128.
 */
export const describeIpv6Subnet = (subnet: Ipv6Subnet): Ipv6SubnetDetails => {
  const { address, prefix } = subnet;
  const network = networkOf(subnet);
  const hostMask = ipv6PrefixToMask(128) ^ ipv6PrefixToMask(prefix);
  const firstAddress = formatIpv6Compressed(network);
  return {
    addressFull: formatIpv6Full(address),
    addressCompressed: formatIpv6Compressed(address),
    prefix,
    networkPrefix: `${firstAddress}/${String(prefix)}`,
    firstAddress,
    lastAddress: formatIpv6Compressed(network | hostMask),
    subnet64Count: prefix > 64 ? 0n : 1n << BigInt(64 - prefix),
    addressType: classifyIpv6Address(address),
  };
};
