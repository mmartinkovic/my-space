import { formatIpv4Address, parseIpv4Address } from '../ipv4/address.ts';

/** Why an IPv6 input was rejected; the UI maps each code to a localised message. */
export type Ipv6ParseError =
  'empty' | 'missingPrefix' | 'invalidFormat' | 'invalidAddress' | 'invalidPrefix';

export type Ipv6ParseResult<Value> =
  { ok: true; value: Value } | { ok: false; error: Ipv6ParseError };

const addressBits = 128;
const groupCount = 8;
const allOnes = (1n << 128n) - 1n;
const groupPattern = /^[\da-f]{1,4}$/i;
const prefixPattern = /^\/?(0|[1-9]\d{0,2})$/;

const ok = <Value>(value: Value): Ipv6ParseResult<Value> => ({ ok: true, value });
const fail = <Value>(error: Ipv6ParseError): Ipv6ParseResult<Value> => ({ ok: false, error });

/** Rewrites a dotted-quad tail (`::ffff:192.0.2.1`) as two hex groups; `null` when malformed. */
const expandIpv4Tail = (text: string): string | null => {
  if (!text.includes('.')) {
    return text;
  }
  const tailStart = text.lastIndexOf(':') + 1;
  const tail = parseIpv4Address(text.slice(tailStart));
  if (tailStart === 0 || !tail.ok) {
    return null;
  }
  const high = (tail.value >>> 16).toString(16);
  const low = (tail.value & 0xff_ff).toString(16);
  return `${text.slice(0, tailStart)}${high}:${low}`;
};

const splitGroups = (text: string): string[] => (text === '' ? [] : text.split(':'));

/** The eight hex groups of an address with `::` filled in, or `null` when malformed. */
const expandGroups = (text: string): string[] | null => {
  const [head = '', tail, ...rest] = text.split('::');
  if (rest.length > 0) {
    return null;
  }
  const headGroups = splitGroups(head);
  const tailGroups = tail === undefined ? [] : splitGroups(tail);
  const missing = groupCount - headGroups.length - tailGroups.length;
  // `::` stands for at least one group (RFC 4291 §2.2); without it all eight must be there.
  if (tail === undefined ? missing !== 0 : missing < 1) {
    return null;
  }
  const groups = [...headGroups, ...Array.from({ length: missing }, () => '0'), ...tailGroups];
  return groups.every((group) => groupPattern.test(group)) ? groups : null;
};

/**
 * Parses any RFC 4291 text form (full, compressed with `::`, dotted-quad tail, either case)
 * into its unsigned 128-bit value. Zone ids (`%eth0`) and brackets are rejected.
 */
export const parseIpv6Address = (text: string): Ipv6ParseResult<bigint> => {
  if (text === '') {
    return fail('empty');
  }
  const hexText = expandIpv4Tail(text);
  const groups = hexText === null ? null : expandGroups(hexText);
  return groups === null
    ? fail('invalidAddress')
    : ok(BigInt(`0x${groups.map((group) => group.padStart(4, '0')).join('')}`));
};

/** Parses a prefix length (`64` or `/64`, 0-128, no leading zeros). */
export const parseIpv6Prefix = (text: string): Ipv6ParseResult<number> => {
  if (text === '') {
    return fail('empty');
  }
  const prefix = Number(text.replace('/', ''));
  return prefixPattern.test(text) && prefix <= addressBits ? ok(prefix) : fail('invalidPrefix');
};

/**
 * Network mask of a prefix length as an unsigned 128-bit value.
 *
 * @throws RangeError when the prefix is not an integer from 0 to 128.
 */
export const ipv6PrefixToMask = (prefix: number): bigint => {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > addressBits) {
    throw new RangeError(`IPv6 prefix out of range: ${String(prefix)}`);
  }
  return allOnes ^ (allOnes >> BigInt(prefix));
};

/** The 32 hex digits of an address. */
const toHexDigits = (address: bigint): string => {
  if (address < 0n || address > allOnes) {
    throw new RangeError(`IPv6 address out of range: ${String(address)}`);
  }
  return address.toString(16).padStart(32, '0');
};

const toFullGroups = (address: bigint): string[] => {
  const digits = toHexDigits(address);
  return Array.from({ length: groupCount }, (_, index) => digits.slice(index * 4, index * 4 + 4));
};

/**
 * Full form: eight groups of four lower-case digits.
 *
 * @throws RangeError when the address is not an unsigned 128-bit value.
 */
export const formatIpv6Full = (address: bigint): string => toFullGroups(address).join(':');

type ZeroRun = { start: number; length: number };

/** Longest run of zero groups, the first one when several are equally long. */
const longestZeroRun = (groups: readonly string[]): ZeroRun => {
  let longest: ZeroRun = { start: 0, length: 0 };
  let current: ZeroRun = { start: 0, length: 0 };
  for (const [index, group] of groups.entries()) {
    current =
      group === '0'
        ? { start: current.start, length: current.length + 1 }
        : { start: index + 1, length: 0 };
    if (current.length > longest.length) {
      longest = current;
    }
  }
  return longest;
};

/** Whether the address is IPv4-mapped (`::ffff:0:0/96`). */
export const isIpv4MappedAddress = (address: bigint): boolean => address >> 32n === 0xff_ffn;

/**
 * Canonical compressed form of RFC 5952: lower case, no leading zeros, `::` for the longest
 * run of at least two zero groups. IPv4-mapped addresses keep the dotted quad (§5).
 *
 * @throws RangeError when the address is not an unsigned 128-bit value.
 */
export const formatIpv6Compressed = (address: bigint): string => {
  const groups = toFullGroups(address).map((group) => group.replace(/^0{1,3}/, ''));
  if (isIpv4MappedAddress(address)) {
    return `::ffff:${formatIpv4Address(Number(address & 0xff_ff_ff_ffn))}`;
  }
  const { start, length } = longestZeroRun(groups);
  if (length < 2) {
    return groups.join(':');
  }
  return `${groups.slice(0, start).join(':')}::${groups.slice(start + length).join(':')}`;
};

/**
 * Name for a reverse (PTR) lookup: the 32 hex digits in reverse order under `ip6.arpa`
 * (RFC 3596 §2.5), without a trailing dot.
 *
 * @throws RangeError when the address is not an unsigned 128-bit value.
 */
export const ipv6ReverseName = (address: bigint): string =>
  `${Array.from(toHexDigits(address)).reverse().join('.')}.ip6.arpa`;
