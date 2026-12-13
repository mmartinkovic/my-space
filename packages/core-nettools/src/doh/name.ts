import { formatIpv4Address, parseIpv4Address } from '../ipv4/address.ts';
import type { DnsRecordType } from './codes.ts';

/** Why a DNS name was rejected; the UI maps each code to a localised message. */
export type DnsNameError = 'empty' | 'nonAscii' | 'invalidCharacter' | 'invalidLabel' | 'tooLong';

export type DnsNameResult = { ok: true; value: string } | { ok: false; error: DnsNameError };

const root = '.';
const maxNameLength = 253;
const maxLabelLength = 63;
const nonAsciiPattern = /[\u{80}-\u{10ffff}]/u;
// Underscores are valid in DNS names (`_dmarc`, `_xmpp-client._tcp`), unlike in host names.
const allowedPattern = /^[\w.-]+$/;

/**
 * Checks a DNS name and returns it trimmed and without the optional trailing dot (the root
 * zone stays `.`). Non-ASCII names are rejected because the resolvers accept only their
 * punycode form (`xn--…`).
 */
export const parseDnsName = (text: string): DnsNameResult => {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: false, error: 'empty' };
  }
  if (trimmed === root) {
    return { ok: true, value: root };
  }
  if (nonAsciiPattern.test(trimmed)) {
    return { ok: false, error: 'nonAscii' };
  }
  if (!allowedPattern.test(trimmed)) {
    return { ok: false, error: 'invalidCharacter' };
  }
  const name = trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
  if (name.split('.').some((label) => label === '' || label.length > maxLabelLength)) {
    return { ok: false, error: 'invalidLabel' };
  }
  return name.length > maxNameLength ? { ok: false, error: 'tooLong' } : { ok: true, value: name };
};

/** PTR query name of an unsigned 32-bit IPv4 address, e.g. `4.3.2.1.in-addr.arpa` for 1.2.3.4. */
export const ipv4ReverseName = (address: number): string =>
  `${formatIpv4Address(address).split('.').reverse().join('.')}.in-addr.arpa`;

/** The name to query: the checked name, or the reverse name when a PTR lookup is given an IPv4 address. */
export const toDnsQueryName = ({
  name,
  type,
}: {
  name: string;
  type: DnsRecordType;
}): DnsNameResult => {
  const address = type === 'PTR' ? parseIpv4Address(name.trim()) : null;
  return address?.ok ? { ok: true, value: ipv4ReverseName(address.value) } : parseDnsName(name);
};
