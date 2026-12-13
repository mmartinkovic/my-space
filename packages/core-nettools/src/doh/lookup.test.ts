import { describe, expect, it } from 'vitest';
import cloudflare from './__fixtures__/cloudflare.json';
import google from './__fixtures__/google.json';
import { lookupDns, lookupDnsOnResolver, type DohFetch } from './lookup.ts';

type Reply = { status: number; body: string } | { networkError: Error };
type FakeRequest = { url: string; headers: Record<string, string> };

const cloudflareUrl = 'https://cloudflare-dns.com/dns-query';
const googleUrl = 'https://dns.google/resolve';

const json = (body: unknown): Reply => ({ status: 200, body: JSON.stringify(body) });

/** Answers per resolver and records the requests. */
const createFakeFetch = (replies: { cloudflare: Reply; google: Reply }) => {
  const requests: FakeRequest[] = [];
  const fetch: DohFetch = (url, { headers }) => {
    requests.push({ url, headers });
    const reply = url.startsWith(cloudflareUrl) ? replies.cloudflare : replies.google;
    if ('networkError' in reply) {
      return Promise.reject(reply.networkError);
    }
    const { status, body } = reply;
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      text: () => Promise.resolve(body),
    });
  };
  return { fetch, requests };
};

const healthy = { cloudflare: json(cloudflare.mx), google: json(google.mx) };
const offline = new TypeError('Failed to fetch');

describe('lookupDns', () => {
  it('asks Cloudflare first and names it in the result', async () => {
    const { fetch, requests } = createFakeFetch(healthy);

    const result = await lookupDns({ name: ' ietf.org ', type: 'MX', fetch });

    expect(result).toMatchObject({
      ok: true,
      resolver: 'cloudflare',
      response: { Status: 0, Answer: cloudflare.mx.Answer },
    });
    expect(requests).toEqual([
      {
        url: `${cloudflareUrl}?name=ietf.org&type=MX`,
        headers: { Accept: 'application/dns-json' },
      },
    ]);
  });

  it.each<[string, Reply]>([
    ['a network error', { networkError: offline }],
    ['HTTP 500', { status: 500, body: '' }],
    ['HTTP 503', { status: 503, body: 'unavailable' }],
  ])('falls back to Google on %s', async (_name, reply) => {
    const { fetch, requests } = createFakeFetch({ ...healthy, cloudflare: reply });

    const result = await lookupDns({ name: 'ietf.org', type: 'MX', fetch });

    expect(result).toMatchObject({
      ok: true,
      resolver: 'google',
      response: { Answer: google.mx.Answer },
    });
    expect(requests.map(({ url }) => url)).toEqual([
      `${cloudflareUrl}?name=ietf.org&type=MX`,
      `${googleUrl}?name=ietf.org&type=MX`,
    ]);
  });

  it.each<[string, Reply, object]>([
    ['HTTP 400', { status: 400, body: '{"error":"bad"}' }, { kind: 'http', status: 400 }],
    ['HTTP 429', { status: 429, body: '' }, { kind: 'http', status: 429 }],
    ['a body that is not JSON', { status: 200, body: '<html>' }, { kind: 'invalid-response' }],
    ['a body of another shape', json({ Status: 0 }), { kind: 'invalid-response' }],
  ])('does not fall back on %s', async (_name, reply, error) => {
    const { fetch, requests } = createFakeFetch({ ...healthy, cloudflare: reply });

    const result = await lookupDns({ name: 'ietf.org', type: 'MX', fetch });

    expect(result).toMatchObject({ ok: false, error: { ...error, resolver: 'cloudflare' } });
    expect(requests).toHaveLength(1);
  });

  it('does not fall back on a DNS failure', async () => {
    const { fetch, requests } = createFakeFetch({
      ...healthy,
      cloudflare: json(cloudflare.nxdomain),
    });

    const result = await lookupDns({ name: 'nonexistent.invalid', type: 'A', fetch });

    expect(result).toMatchObject({ ok: true, resolver: 'cloudflare', response: { Status: 3 } });
    expect(requests).toHaveLength(1);
  });

  it("returns Google's error when both resolvers fail", async () => {
    const { fetch } = createFakeFetch({
      cloudflare: { status: 502, body: '' },
      google: { networkError: offline },
    });

    expect(await lookupDns({ name: 'ietf.org', type: 'MX', fetch })).toEqual({
      ok: false,
      error: { kind: 'network', resolver: 'google', cause: offline },
    });
  });

  it('treats a connection lost while reading the body as a network error', async () => {
    const fetch: DohFetch = () =>
      Promise.resolve({ ok: true, status: 200, text: () => Promise.reject(offline) });

    expect(await lookupDns({ name: 'ietf.org', type: 'MX', fetch })).toMatchObject({
      ok: false,
      error: { kind: 'network', resolver: 'google' },
    });
  });

  it('rejects an invalid name without a request', async () => {
    const { fetch, requests } = createFakeFetch(healthy);

    expect(await lookupDns({ name: 'example.com&type=A', type: 'MX', fetch })).toEqual({
      ok: false,
      error: { kind: 'invalid-name', reason: 'invalidCharacter' },
    });
    expect(requests).toEqual([]);
  });

  it('asks for the reverse name of an IPv4 address', async () => {
    const { fetch, requests } = createFakeFetch({ ...healthy, cloudflare: json(cloudflare.ptr) });

    const result = await lookupDns({ name: '8.8.8.8', type: 'PTR', fetch });

    expect(result).toMatchObject({ ok: true, response: { Answer: [{ data: 'dns.google.' }] } });
    expect(requests.map(({ url }) => url)).toEqual([
      `${cloudflareUrl}?name=8.8.8.8.in-addr.arpa&type=PTR`,
    ]);
  });
});

describe('lookupDnsOnResolver', () => {
  it.each(['cloudflare', 'google'] as const)('asks only %s', async (resolver) => {
    const { fetch, requests } = createFakeFetch(healthy);

    const result = await lookupDnsOnResolver({ resolver, name: 'ietf.org', type: 'MX', fetch });

    expect(result).toMatchObject({ ok: true, resolver });
    expect(requests).toHaveLength(1);
  });

  it('does not fall back', async () => {
    const { fetch, requests } = createFakeFetch({
      ...healthy,
      cloudflare: { networkError: offline },
    });

    const result = await lookupDnsOnResolver({
      resolver: 'cloudflare',
      name: 'ietf.org',
      type: 'MX',
      fetch,
    });

    expect(result).toMatchObject({ ok: false, error: { kind: 'network', resolver: 'cloudflare' } });
    expect(requests).toHaveLength(1);
  });
});
