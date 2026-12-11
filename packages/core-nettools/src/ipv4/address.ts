/** Why an IPv4 input was rejected; the UI maps each code to a localised message. */
export type Ipv4ParseError =
  'empty' | 'missingMask' | 'invalidFormat' | 'invalidAddress' | 'invalidMask';

export type Ipv4ParseResult<Value> =
  { ok: true; value: Value } | { ok: false; error: Ipv4ParseError };

const octetPattern = /^(0|[1-9]\d{0,2})$/;
const prefixPattern = /^\/?(0|[1-9]\d?)$/;
const allOnes = 0xff_ff_ff_ff;
const addressBits = 32;

const ok = <Value>(value: Value): Ipv4ParseResult<Value> => ({ ok: true, value });
const fail = <Value>(error: Ipv4ParseError): Ipv4ParseResult<Value> => ({ ok: false, error });

const parseDottedQuad = (text: string): number | null => {
  const octets = text.split('.');
  if (octets.length !== 4) {
    return null;
  }
  let value = 0;
  for (const octet of octets) {
    if (!octetPattern.test(octet) || Number(octet) > 255) {
      return null;
    }
    value = value * 256 + Number(octet);
  }
  return value;
};

/**
 * Strict dotted-quad IPv4 check: four decimal octets 0-255 without leading zeros (a leading
 * zero is rejected because some parsers read it as octal).
 */
export const isIpv4Address = (text: string): boolean => parseDottedQuad(text) !== null;

/** Parses a strict dotted-quad address (see `isIpv4Address`) into its unsigned 32-bit value. */
export const parseIpv4Address = (text: string): Ipv4ParseResult<number> => {
  if (text === '') {
    return fail('empty');
  }
  const value = parseDottedQuad(text);
  return value === null ? fail('invalidAddress') : ok(value);
};

/** Dotted-quad form of an unsigned 32-bit value. */
export const formatIpv4Address = (value: number): string =>
  [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join('.');

/** Dotted binary form, e.g. `11000000.10101000.00000001.00000001`. */
export const formatIpv4Binary = (value: number): string =>
  [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]
    .map((octet) => octet.toString(2).padStart(8, '0'))
    .join('.');

/**
 * Subnet mask of a prefix length as an unsigned 32-bit value.
 *
 * @throws RangeError when the prefix is not an integer from 0 to 32.
 */
export const prefixToMask = (prefix: number): number => {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > addressBits) {
    throw new RangeError(`IPv4 prefix out of range: ${String(prefix)}`);
  }
  // A shift by 32 is a no-op in JavaScript, so /0 needs its own branch.
  return prefix === 0 ? 0 : (allOnes << (addressBits - prefix)) >>> 0;
};

/** Prefix length of a mask whose one bits are contiguous from the left, otherwise `null`. */
const maskToPrefix = (mask: number): number | null => {
  for (let prefix = 0; prefix <= addressBits; prefix += 1) {
    if (prefixToMask(prefix) === mask) {
      return prefix;
    }
  }
  return null;
};

/**
 * Parses a mask given as a prefix length (`24` or `/24`, 0-32, no leading zeros) or in
 * dotted form (`255.255.255.0`, contiguous one bits only) into its prefix length.
 */
export const parseIpv4Prefix = (text: string): Ipv4ParseResult<number> => {
  if (text === '') {
    return fail('empty');
  }
  if (prefixPattern.test(text)) {
    const prefix = Number(text.replace('/', ''));
    return prefix <= addressBits ? ok(prefix) : fail('invalidMask');
  }
  const mask = parseDottedQuad(text);
  const prefix = mask === null ? null : maskToPrefix(mask);
  return prefix === null ? fail('invalidMask') : ok(prefix);
};
