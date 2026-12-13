import type { DnsRecordType } from './codes.ts';
import { toDnsQueryName, type DnsNameError } from './name.ts';
import { dohResponseSchema, type DohResponse } from './response.ts';

/** Public resolvers with a DoH JSON API, in the order `lookupDns` asks them. */
export const dnsResolvers = ['cloudflare', 'google'] as const;

export type DnsResolver = (typeof dnsResolvers)[number];

const resolverEndpoints = {
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  google: 'https://dns.google/resolve',
} as const satisfies Record<DnsResolver, string>;

/**
 * The part of the platform `fetch` the lookup uses. Declared here because this package is
 * built without DOM or Node typings; the global `fetch` of every target satisfies it. A
 * timeout is up to the caller: an aborted request rejects and counts as a network error.
 */
export type DohFetch = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  text: () => Promise<string>;
}>;

export type DnsLookupError =
  /** The name was rejected before any request. */
  | { readonly kind: 'invalid-name'; readonly reason: DnsNameError }
  /** No response, or the connection broke while reading it. */
  | { readonly kind: 'network'; readonly resolver: DnsResolver; readonly cause: unknown }
  | { readonly kind: 'http'; readonly resolver: DnsResolver; readonly status: number }
  /** A 2xx body that is not JSON or not a DoH response. */
  | { readonly kind: 'invalid-response'; readonly resolver: DnsResolver; readonly cause: unknown };

export type DnsLookupResult =
  | { readonly ok: true; readonly resolver: DnsResolver; readonly response: DohResponse }
  | { readonly ok: false; readonly error: DnsLookupError };

export type DnsLookupOptions = {
  /** As typed by the user; a PTR lookup also takes an IPv4 address. */
  readonly name: string;
  readonly type: DnsRecordType;
  readonly fetch: DohFetch;
};

const parseBody = (resolver: DnsResolver, text: string): DnsLookupResult => {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (cause: unknown) {
    return { ok: false, error: { kind: 'invalid-response', resolver, cause } };
  }
  const parsed = dohResponseSchema.safeParse(body);
  return parsed.success
    ? { ok: true, resolver, response: parsed.data }
    : { ok: false, error: { kind: 'invalid-response', resolver, cause: parsed.error } };
};

/** Looks a name up on one resolver. A DNS failure such as NXDOMAIN is a successful lookup. */
export const lookupDnsOnResolver = async ({
  resolver,
  name,
  type,
  fetch: send,
}: DnsLookupOptions & { readonly resolver: DnsResolver }): Promise<DnsLookupResult> => {
  const queryName = toDnsQueryName({ name, type });
  if (!queryName.ok) {
    return { ok: false, error: { kind: 'invalid-name', reason: queryName.error } };
  }
  const url = `${resolverEndpoints[resolver]}?name=${encodeURIComponent(queryName.value)}&type=${type}`;
  try {
    const response = await send(url, { headers: { Accept: 'application/dns-json' } });
    return response.ok
      ? parseBody(resolver, await response.text())
      : { ok: false, error: { kind: 'http', resolver, status: response.status } };
  } catch (cause: unknown) {
    return { ok: false, error: { kind: 'network', resolver, cause } };
  }
};

const isResolverOutage = (result: DnsLookupResult): boolean =>
  !result.ok &&
  (result.error.kind === 'network' || (result.error.kind === 'http' && result.error.status >= 500));

/**
 * Looks a name up on Cloudflare, and on Google when Cloudflare is unreachable or answers with
 * a 5xx. When both fail, the error is Google's.
 */
export const lookupDns = async (options: DnsLookupOptions): Promise<DnsLookupResult> => {
  const primary = await lookupDnsOnResolver({ ...options, resolver: 'cloudflare' });
  return isResolverOutage(primary)
    ? lookupDnsOnResolver({ ...options, resolver: 'google' })
    : primary;
};
