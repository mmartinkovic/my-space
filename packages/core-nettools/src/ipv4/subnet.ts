import {
  formatIpv4Address,
  formatIpv4Binary,
  parseIpv4Address,
  parseIpv4Prefix,
  prefixToMask,
} from './address.ts';
import type { Ipv4ParseResult } from './address.ts';

/** An address together with the prefix length of its subnet. */
export type Ipv4Subnet = {
  /** Unsigned 32-bit value of the entered address (any address inside the subnet). */
  address: number;
  /** 0-32. */
  prefix: number;
};

/** Historic classful category, by the leading bits of the address. */
export type Ipv4AddressClass = 'A' | 'B' | 'C' | 'D' | 'E';

export const ipv4AddressTypes = [
  'thisNetwork',
  'loopback',
  'private',
  'cgnat',
  'linkLocal',
  'documentation',
  'multicast',
  'broadcast',
  'reserved',
  'public',
] as const;

/** Special-purpose range an address belongs to; `public` when none applies. */
export type Ipv4AddressType = (typeof ipv4AddressTypes)[number];

export type Ipv4SubnetDetails = {
  address: string;
  prefix: number;
  network: string;
  /** `null` for /31 (point-to-point, RFC 3021) and /32 (single host), which have none. */
  broadcast: string | null;
  firstHost: string;
  lastHost: string;
  /** Usable hosts: /31 has 2, /32 has 1, every other prefix all addresses minus 2. */
  hostCount: number;
  /** All addresses in the subnet, 2^(32 - prefix). */
  addressCount: number;
  mask: string;
  maskBinary: string;
  wildcard: string;
  addressBinary: string;
  /**
   * Position in `addressBinary` and `maskBinary` where the host bits begin; the characters
   * before it (dots included) are the network part.
   */
  hostBitsStart: number;
  addressClass: Ipv4AddressClass;
  addressType: Ipv4AddressType;
};

type Ipv4Range = { base: number; prefix: number; type: Ipv4AddressType };

/** Special-purpose ranges from RFC 6890 that the calculator names; first match wins. */
const specialRanges: readonly Ipv4Range[] = [
  { base: 0x00_00_00_00, prefix: 8, type: 'thisNetwork' },
  { base: 0x7f_00_00_00, prefix: 8, type: 'loopback' },
  { base: 0x0a_00_00_00, prefix: 8, type: 'private' },
  { base: 0xac_10_00_00, prefix: 12, type: 'private' },
  { base: 0xc0_a8_00_00, prefix: 16, type: 'private' },
  { base: 0x64_40_00_00, prefix: 10, type: 'cgnat' },
  { base: 0xa9_fe_00_00, prefix: 16, type: 'linkLocal' },
  { base: 0xc0_00_02_00, prefix: 24, type: 'documentation' },
  { base: 0xc6_33_64_00, prefix: 24, type: 'documentation' },
  { base: 0xcb_00_71_00, prefix: 24, type: 'documentation' },
  { base: 0xe0_00_00_00, prefix: 4, type: 'multicast' },
  { base: 0xff_ff_ff_ff, prefix: 32, type: 'broadcast' },
  { base: 0xf0_00_00_00, prefix: 4, type: 'reserved' },
];

const networkOf = ({ address, prefix }: Ipv4Subnet): number =>
  (address & prefixToMask(prefix)) >>> 0;

const isInRange = (address: number, range: Ipv4Range): boolean =>
  networkOf({ address, prefix: range.prefix }) === range.base;

export const classifyIpv4Address = (address: number): Ipv4AddressType =>
  specialRanges.find((range) => isInRange(address, range))?.type ?? 'public';

export const ipv4AddressClassOf = (address: number): Ipv4AddressClass => {
  const firstOctet = address >>> 24;
  if (firstOctet < 128) {
    return 'A';
  }
  if (firstOctet < 192) {
    return 'B';
  }
  if (firstOctet < 224) {
    return 'C';
  }
  return firstOctet < 240 ? 'D' : 'E';
};

/**
 * Parses `address/prefix`, `address/mask` or the same two parts separated by whitespace,
 * e.g. `192.168.1.10/24`, `192.168.1.10/255.255.255.0` or `192.168.1.10 255.255.255.0`.
 * Surrounding whitespace is ignored.
 */
export const parseIpv4Subnet = (text: string): Ipv4ParseResult<Ipv4Subnet> => {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: false, error: 'empty' };
  }
  const parts = trimmed.split(/\s*\/\s*|\s+/);
  const [addressText, maskText] = parts;
  if (addressText === undefined || parts.length > 2) {
    return { ok: false, error: 'invalidFormat' };
  }
  const address = parseIpv4Address(addressText);
  if (!address.ok) {
    return address.error === 'empty' ? { ok: false, error: 'invalidFormat' } : address;
  }
  if (maskText === undefined || maskText === '') {
    return { ok: false, error: 'missingMask' };
  }
  const prefix = parseIpv4Prefix(maskText);
  return prefix.ok ? { ok: true, value: { address: address.value, prefix: prefix.value } } : prefix;
};

const usableRange = ({
  network,
  last,
  prefix,
}: {
  network: number;
  last: number;
  prefix: number;
}): { firstHost: number; lastHost: number; hostCount: number } => {
  switch (prefix) {
    case 32:
      return { firstHost: network, lastHost: network, hostCount: 1 };
    case 31:
      return { firstHost: network, lastHost: last, hostCount: 2 };
    default:
      return { firstHost: network + 1, lastHost: last - 1, hostCount: last - network - 1 };
  }
};

/**
 * Everything the subnet calculator shows for an address and prefix.
 *
 * @throws RangeError when the address is not an unsigned 32-bit integer or the prefix is not
 * an integer from 0 to 32.
 */
export const describeIpv4Subnet = (subnet: Ipv4Subnet): Ipv4SubnetDetails => {
  if (!Number.isInteger(subnet.address) || subnet.address < 0 || subnet.address > 0xff_ff_ff_ff) {
    throw new RangeError(`IPv4 address out of range: ${String(subnet.address)}`);
  }
  const mask = prefixToMask(subnet.prefix);
  const wildcard = ~mask >>> 0;
  const network = networkOf(subnet);
  const last = (network | wildcard) >>> 0;
  const { firstHost, lastHost, hostCount } = usableRange({ network, last, prefix: subnet.prefix });
  return {
    address: formatIpv4Address(subnet.address),
    prefix: subnet.prefix,
    network: formatIpv4Address(network),
    broadcast: subnet.prefix >= 31 ? null : formatIpv4Address(last),
    firstHost: formatIpv4Address(firstHost),
    lastHost: formatIpv4Address(lastHost),
    hostCount,
    addressCount: wildcard + 1,
    mask: formatIpv4Address(mask),
    maskBinary: formatIpv4Binary(mask),
    wildcard: formatIpv4Address(wildcard),
    addressBinary: formatIpv4Binary(subnet.address),
    hostBitsStart: Math.min(subnet.prefix + Math.floor(subnet.prefix / 8), 35),
    addressClass: ipv4AddressClassOf(subnet.address),
    addressType: classifyIpv4Address(subnet.address),
  };
};
