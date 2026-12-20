import {
  dnsResolvers,
  ipv6ReverseName,
  lookupDns,
  lookupDnsOnResolver,
  parseIpv6Address,
  type DnsLookupResult,
  type DohFetch,
} from '@projectu/core-nettools';
import type { DnsQuery } from './query-params.ts';

/** Per resolver; without it a hanging Cloudflare would never fall back to Google. */
const resolverTimeoutMs = 5000;

const dohFetch: DohFetch = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(resolverTimeoutMs) });

/** A PTR lookup of an IPv6 address asks for its `ip6.arpa` name; core-nettools reverses IPv4 itself. */
const lookupName = ({ name, type }: Pick<DnsQuery, 'name' | 'type'>): string => {
  if (type !== 'PTR') return name;
  const address = parseIpv6Address(name.trim());
  return address.ok ? ipv6ReverseName(address.value) : name;
};

/**
 * Looks the query up from the browser: on Cloudflare with Google as the fallback, or on both
 * resolvers at once (one result each, in the order of `dnsResolvers`) when comparing.
 */
export const runDnsQuery = async ({
  name,
  type,
  compare,
}: DnsQuery): Promise<readonly DnsLookupResult[]> => {
  const options = { name: lookupName({ name, type }), type, fetch: dohFetch };
  return compare
    ? Promise.all(dnsResolvers.map((resolver) => lookupDnsOnResolver({ ...options, resolver })))
    : [await lookupDns(options)];
};
