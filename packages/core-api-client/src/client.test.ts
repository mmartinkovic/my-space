import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  bearerAuth,
  cookieAuth,
  createApiClient,
  type AuthStrategy,
  type FetchLike,
  type FetchRequest,
} from './index.ts';

const itemSchema = z.object({ id: z.number(), name: z.string() });

type Call = { url: string; request: FetchRequest };

/** A client whose `fetch` records every call and answers with a fixed status and body. */
const setup = ({
  status = 200,
  body = '{"id":1,"name":"first"}',
  auth = cookieAuth,
}: { status?: number; body?: string; auth?: AuthStrategy } = {}) => {
  const calls: Call[] = [];
  const fetch: FetchLike = (url, request) => {
    calls.push({ url, request });
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      text: () => Promise.resolve(body),
    });
  };
  return { calls, client: createApiClient({ baseUrl: 'https://app.example.com', auth, fetch }) };
};

describe('successful requests', () => {
  it('returns the body parsed by the schema, without undeclared fields', async () => {
    const { client } = setup({ body: '{"id":1,"name":"first","extra":true}' });

    const result = await client.get('/api/items/1', { schema: itemSchema });

    expect(result).toEqual({ ok: true, data: { id: 1, name: 'first' } });
  });

  it('sends a GET without a body or content type', async () => {
    const { client, calls } = setup();

    await client.get('/api/items/1', { schema: itemSchema });

    expect(calls).toEqual([
      {
        url: 'https://app.example.com/api/items/1',
        request: {
          method: 'GET',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        },
      },
    ]);
  });

  it('encodes query parameters and leaves out undefined ones', async () => {
    const { client, calls } = setup();

    await client.get('/api/items', {
      schema: itemSchema,
      query: { from: '2026-01-01T00:00:00+01:00', q: 'a&b c', limit: 5, done: false, x: undefined },
    });

    expect(calls[0]?.url).toBe(
      'https://app.example.com/api/items?from=2026-01-01T00%3A00%3A00%2B01%3A00&q=a%26b%20c&limit=5&done=false',
    );
  });

  it.each([
    ['post', 'POST'],
    ['patch', 'PATCH'],
    ['delete', 'DELETE'],
  ] as const)('%s sends its body as JSON', async (name, method) => {
    const { client, calls } = setup();

    await client[name]('/api/items', { schema: itemSchema, body: { name: 'first' } });

    expect(calls[0]?.request).toEqual({
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: '{"name":"first"}',
    });
  });

  it('sends an empty object for a write without a body', async () => {
    const { client, calls } = setup();

    await client.post('/api/items/1/complete', { schema: itemSchema });

    expect(calls[0]?.request.body).toBe('{}');
  });

  it('accepts an empty 204 response with an undefined schema', async () => {
    const { client } = setup({ status: 204, body: '' });

    const result = await client.delete('/api/items/1', { schema: z.undefined() });

    expect(result).toEqual({ ok: true, data: undefined });
  });
});

describe('auth strategies', () => {
  it('sends the bearer token and no cookies', async () => {
    const { client, calls } = setup({ auth: bearerAuth(() => Promise.resolve('token-1')) });

    await client.get('/api/items/1', { schema: itemSchema });

    expect(calls[0]?.request.credentials).toBe('omit');
    expect(calls[0]?.request.headers['Authorization']).toBe('Bearer token-1');
  });

  it('omits the authorization header while there is no token', async () => {
    const { client, calls } = setup({ auth: bearerAuth(() => Promise.resolve(undefined)) });

    await client.get('/api/items/1', { schema: itemSchema });

    expect(calls[0]?.request.headers).toEqual({ Accept: 'application/json' });
  });

  it('asks for the token again on every request', async () => {
    const tokens = ['token-1', 'token-2'];
    const { client, calls } = setup({ auth: bearerAuth(() => Promise.resolve(tokens.shift())) });

    await client.get('/api/items/1', { schema: itemSchema });
    await client.get('/api/items/1', { schema: itemSchema });

    expect(calls.map((call) => call.request.headers['Authorization'])).toEqual([
      'Bearer token-1',
      'Bearer token-2',
    ]);
  });

  it('rejects without sending anything when the strategy fails', async () => {
    const failure = new Error('secure storage locked');
    const { client, calls } = setup({ auth: bearerAuth(() => Promise.reject(failure)) });

    await expect(client.get('/api/items/1', { schema: itemSchema })).rejects.toBe(failure);
    expect(calls).toEqual([]);
  });
});

describe('failures', () => {
  it('returns the API error body with its status', async () => {
    const issues = [{ path: 'name', message: 'Required' }];
    const { client } = setup({
      status: 400,
      body: JSON.stringify({ error: { code: 'validation', message: 'Invalid request', issues } }),
    });

    const result = await client.post('/api/items', { schema: itemSchema, body: {} });

    expect(result).toEqual({
      ok: false,
      error: { kind: 'api', status: 400, code: 'validation', message: 'Invalid request', issues },
    });
  });

  it('returns a network error with its cause when fetch rejects', async () => {
    const cause = new TypeError('Failed to fetch');
    const client = createApiClient({
      baseUrl: '',
      auth: cookieAuth,
      fetch: () => Promise.reject(cause),
    });

    const result = await client.get('/api/items/1', { schema: itemSchema });

    expect(result).toEqual({ ok: false, error: { kind: 'network', cause } });
  });

  it('returns a network error when reading the body fails', async () => {
    const cause = new TypeError('terminated');
    const client = createApiClient({
      baseUrl: '',
      auth: cookieAuth,
      fetch: () => Promise.resolve({ ok: true, status: 200, text: () => Promise.reject(cause) }),
    });

    const result = await client.get('/api/items/1', { schema: itemSchema });

    expect(result).toEqual({ ok: false, error: { kind: 'network', cause } });
  });

  it('reports which field of a success body does not match the schema', async () => {
    const { client } = setup({ body: '{"id":"1","name":"first"}' });

    const result = await client.get('/api/items/1', { schema: itemSchema });

    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'invalid-response', status: 200, issues: [{ path: 'id' }] },
    });
  });

  it.each([
    [200, '<html>captive portal</html>'],
    [200, ''],
    [502, '<html>Bad Gateway</html>'],
    [500, '{"unexpected":true}'],
    [503, ''],
  ])('treats status %i with body %j as an invalid response', async (status, body) => {
    const { client } = setup({ status, body });

    const result = await client.get('/api/items/1', { schema: itemSchema });

    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid-response', status } });
  });
});
