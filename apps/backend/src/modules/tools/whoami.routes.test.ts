import { errorResponseSchema, whoamiResponseSchema } from '@projectu/core-schemas';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../test/app.ts';
import { createTestSessions } from '../../../test/sessions.ts';

type WhoamiRequest = {
  /** Address of the connecting socket: the client itself or the reverse proxy. */
  readonly remoteAddress?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly trustProxyCidrs?: readonly string[];
};

const requestWhoami = async ({
  remoteAddress = '203.0.113.7',
  headers = {},
  trustProxyCidrs = [],
}: WhoamiRequest = {}) => {
  const testSessions = createTestSessions();
  const app = buildTestApp({ trustProxyCidrs, sessions: testSessions.sessions });
  return app.inject({
    method: 'GET',
    url: '/api/tools/whoami',
    remoteAddress,
    headers: { ...headers, cookie: await testSessions.signIn() },
  });
};

const whoami = async (request: WhoamiRequest = {}) => {
  const response = await requestWhoami(request);
  expect(response.statusCode).toBe(200);
  return whoamiResponseSchema.parse(response.json());
};

describe('GET /api/tools/whoami', () => {
  it('answers 401 without a session', async () => {
    const response = await buildTestApp().inject({ method: 'GET', url: '/api/tools/whoami' });
    expect(response.statusCode).toBe(401);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('unauthorized');
  });

  it('answers 403 to a recovery session', async () => {
    const testSessions = createTestSessions();
    const response = await buildTestApp({ sessions: testSessions.sessions }).inject({
      method: 'GET',
      url: '/api/tools/whoami',
      headers: { cookie: await testSessions.signIn('recovery') },
    });
    expect(response.statusCode).toBe(403);
  });

  it.each([
    { client: 'IPv4', remoteAddress: '203.0.113.7', ip: '203.0.113.7', ipVersion: 4 },
    { client: 'IPv6', remoteAddress: '2001:db8::7', ip: '2001:db8::7', ipVersion: 6 },
    {
      client: 'IPv4-mapped IPv6',
      remoteAddress: '::ffff:203.0.113.7',
      ip: '203.0.113.7',
      ipVersion: 4,
    },
    { client: 'link-local IPv6', remoteAddress: 'fe80::7%eth0', ip: 'fe80::7', ipVersion: 6 },
  ])('returns the address of an $client client', async ({ remoteAddress, ip, ipVersion }) => {
    expect(await whoami({ remoteAddress })).toMatchObject({ ip, ipVersion });
  });

  it.each([
    { proxy: 'a trusted proxy', remoteAddress: '172.30.0.2', ip: '2001:db8::7', ipVersion: 6 },
    {
      proxy: 'a trusted proxy on a dual-stack socket',
      remoteAddress: '::ffff:172.30.0.2',
      ip: '2001:db8::7',
      ipVersion: 6,
    },
    { proxy: 'any other address', remoteAddress: '198.51.100.9', ip: '198.51.100.9', ipVersion: 4 },
  ])('given X-Forwarded-For from $proxy, returns $ip', async ({ remoteAddress, ip, ipVersion }) => {
    const body = await whoami({
      remoteAddress,
      headers: { 'x-forwarded-for': '2001:db8::7' },
      trustProxyCidrs: ['172.30.0.0/24'],
    });
    expect(body).toMatchObject({ ip, ipVersion });
  });

  it('answers 500 when the trusted proxy sends something other than an address', async () => {
    const response = await requestWhoami({
      remoteAddress: '172.30.0.2',
      headers: { 'x-forwarded-for': 'unknown' },
      trustProxyCidrs: ['172.30.0.0/24'],
    });
    expect(response.statusCode).toBe(500);
  });

  it('returns ordinary request headers sorted by name', async () => {
    const { headers } = await whoami({
      headers: {
        'User-Agent': 'vitest',
        'Accept-Language': 'sk-SK,sk;q=0.9',
        'X-Custom': 'value',
        Accept: 'application/json',
      },
    });
    expect(headers).toEqual([
      { name: 'accept', value: 'application/json' },
      { name: 'accept-language', value: 'sk-SK,sk;q=0.9' },
      { name: 'host', value: 'localhost:80' },
      { name: 'user-agent', value: 'vitest' },
      { name: 'x-custom', value: 'value' },
    ]);
  });

  it.each([
    'Authorization',
    'Proxy-Authorization',
    'X-Forwarded-For',
    'X-Forwarded-Host',
    'X-Forwarded-Proto',
    'X-Real-IP',
    'Forwarded',
    'Via',
  ])('leaves %s out of the echo', async (name) => {
    const response = await requestWhoami({ headers: { [name]: 'echo-marker' } });
    expect(response.statusCode).toBe(200);
    expect(response.body.toLowerCase()).not.toContain(name.toLowerCase());
    expect(response.body).not.toContain('echo-marker');
  });

  it('leaves the session cookie out of the echo', async () => {
    const { headers } = await whoami();
    expect(headers.map(({ name }) => name)).not.toContain('cookie');
  });
});
