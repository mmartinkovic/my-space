import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { inspect } from 'node:util';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createFetchJson, describeIntegrationError, type IntegrationError } from './fetch-json.ts';
import { createLimiter, type Limiter } from './limiter.ts';

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

const now = new Date('2026-03-01T12:00:00Z');
const schema = z.object({ id: z.number(), name: z.string() });
const secret = 'secret-token';

const reply =
  (status: number, body: string, headers: Record<string, string> = {}): Handler =>
  (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json', ...headers });
    response.end(body);
  };
const validReply = reply(200, '{"id":1,"name":"first","extra":true}');

let handler = validReply;
const requests: IncomingMessage[] = [];
const server = createServer((request, response) => {
  requests.push(request);
  handler(request, response);
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('fake provider has no TCP address');
}
const url = new URL(`http://127.0.0.1:${String(address.port)}/bot${secret}/items?key=${secret}`);

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const recorded: string[] = [];
const logged: { readonly fields: object; readonly message: string }[] = [];
const record = (fields: object, message: string) => logged.push({ fields, message });
let limiter: Limiter;

beforeEach(() => {
  handler = validReply;
  requests.length = 0;
  recorded.length = 0;
  logged.length = 0;
  limiter = createLimiter([{ burst: 10, intervalMs: 1 }]);
});

const fetchJson = createFetchJson({
  status: {
    recordSuccess: (source) => {
      recorded.push(`${source}: ok`);
      return Promise.resolve();
    },
    recordFailure: (source, error) => {
      recorded.push(`${source}: ${error}`);
      return Promise.resolve();
    },
  },
  log: { info: record, warn: record, error: record },
  clock: () => now,
});

const fetchItem = (options: { readonly timeoutMs?: number; readonly signal?: AbortSignal } = {}) =>
  fetchJson({ source: 'jolpica', url, schema, limiter, ...options });

describe('successful request', () => {
  it('returns the parsed data and records the success', async () => {
    expect(await fetchItem()).toEqual({ ok: true, data: { id: 1, name: 'first' } });
    expect(recorded).toEqual(['jolpica: ok']);
    expect(logged).toEqual([]);
  });

  it('identifies the app and sends the headers of the source', async () => {
    await fetchJson({
      source: 'football_data',
      url,
      schema,
      limiter,
      headers: { 'X-Auth-Token': secret },
    });

    expect(requests[0]).toMatchObject({
      method: 'GET',
      headers: {
        'user-agent': 'projectu-dashboard',
        accept: 'application/json',
        'x-auth-token': secret,
      },
    });
    expect(requests[0]?.headers).not.toHaveProperty('content-type');
  });

  it('POSTs the body as JSON', async () => {
    let received = '';
    handler = (request, response) => {
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        received += chunk;
      });
      request.on('end', () => {
        validReply(request, response);
      });
    };

    const result = await fetchJson({
      source: 'telegram',
      url,
      schema,
      limiter,
      body: { chat_id: 1, text: 'a < b & "c"' },
    });

    expect(result).toEqual({ ok: true, data: { id: 1, name: 'first' } });
    expect(requests[0]).toMatchObject({
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
    });
    expect(JSON.parse(received)).toEqual({ chat_id: 1, text: 'a < b & "c"' });
  });
});

describe('failing source', () => {
  it.each<{
    readonly name: string;
    readonly handler: Handler;
    readonly error: IntegrationError;
    readonly description: string;
  }>([
    {
      name: 'an error status',
      handler: reply(503, 'maintenance'),
      error: { kind: 'http-status', status: 503, bodySample: 'maintenance' },
      description: 'Unexpected HTTP status 503',
    },
    {
      name: 'a redirect, which is not followed',
      handler: reply(302, '', { location: '/elsewhere' }),
      error: { kind: 'http-status', status: 302, bodySample: '' },
      description: 'Unexpected HTTP status 302',
    },
    {
      name: 'a body that is not JSON',
      handler: reply(200, '<html>'),
      error: { kind: 'invalid-response', reason: 'not valid JSON', bodySample: '<html>' },
      description: 'Invalid response: not valid JSON',
    },
    {
      name: 'a body that does not match the schema',
      handler: reply(200, '{"id":"1","name":"first"}'),
      error: {
        kind: 'invalid-response',
        reason: 'id: Invalid input: expected number, received string',
        bodySample: '{"id":"1","name":"first"}',
      },
      description: 'Invalid response: id: Invalid input: expected number, received string',
    },
  ])('reports $name', async ({ handler: failing, error, description }) => {
    handler = failing;

    expect(await fetchItem()).toEqual({ ok: false, error });
    expect(requests).toHaveLength(1);
    expect(recorded).toEqual([`jolpica: ${description}`]);
    expect(logged).toMatchObject([
      {
        fields: { source: 'jolpica', reason: description },
        message: 'data source request failed',
      },
    ]);
  });

  it('keeps only the beginning of a long body', async () => {
    handler = reply(500, 'x'.repeat(10_000));

    expect(await fetchItem()).toEqual({
      ok: false,
      error: { kind: 'http-status', status: 500, bodySample: 'x'.repeat(500) },
    });
  });

  it.each<[string, Handler]>([
    ['never answers', () => undefined],
    [
      'stops in the middle of the body',
      (_request, response) => {
        response.writeHead(200);
        response.write('{"id":');
      },
    ],
  ])('times out when the source %s', async (_case, hanging) => {
    handler = hanging;

    expect(await fetchItem({ timeoutMs: 50 })).toEqual({
      ok: false,
      error: { kind: 'timeout', timeoutMs: 50 },
    });
    expect(recorded).toEqual(['jolpica: No complete response within 50 ms']);
  });

  it('reports a dropped connection without the URL, which can contain secrets', async () => {
    handler = (request) => request.socket.destroy();

    const result = await fetchItem();

    expect(result).toMatchObject({ ok: false, error: { kind: 'network' } });
    expect(recorded).toEqual(['jolpica: Connection failed']);
    expect(logged).toMatchObject([{ fields: { err: { name: 'TypeError' } } }]);
    expect(inspect([result, logged], { depth: null })).not.toContain(secret);
  });
});

describe('404 for an empty result', () => {
  const listSchema = z.array(schema);
  const notFoundSchema = z
    .object({ detail: z.literal('No results found.') })
    .transform((): z.output<typeof listSchema> => []);
  const fetchList = () =>
    fetchJson({ source: 'openf1', url, schema: listSchema, notFoundSchema, limiter });

  it('is a success when the body says there is no data', async () => {
    handler = reply(404, '{"detail":"No results found."}');

    expect(await fetchList()).toEqual({ ok: true, data: [] });
    expect(recorded).toEqual(['openf1: ok']);
    expect(logged).toEqual([]);
  });

  it.each<[string, Handler]>([
    ['any other 404', reply(404, '<html>Not Found</html>')],
    ['the same body with another status', reply(500, '{"detail":"No results found."}')],
  ])('stays a failure for %s', async (_case, failing) => {
    handler = failing;

    expect(await fetchList()).toMatchObject({ ok: false, error: { kind: 'http-status' } });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatch(/^openf1: Unexpected HTTP status /);
  });
});

describe('429', () => {
  it.each<[string, Record<string, string>, number]>([
    ['seconds', { 'retry-after': '120' }, 120_000],
    ['an HTTP date', { 'retry-after': 'Sun, 01 Mar 2026 12:00:30 GMT' }, 30_000],
    ['an HTTP date in the past', { 'retry-after': 'Sun, 01 Mar 2026 11:00:00 GMT' }, 0],
    ['an unreadable value', { 'retry-after': 'soon' }, 60_000],
    ['no value', {}, 60_000],
  ])('waits as told by Retry-After with %s', async (_case, headers, retryAfterMs) => {
    handler = reply(429, '', headers);

    expect(await fetchItem()).toEqual({ ok: false, error: { kind: 'rate-limited', retryAfterMs } });
  });

  const readRetryAfterSeconds = (json: unknown): number | undefined =>
    z.object({ retry_after: z.number() }).safeParse(json).data?.retry_after;

  it.each<[string, Handler, number]>([
    ['the body when there is no header', reply(429, '{"retry_after":7}'), 7_000],
    ['the header over the body', reply(429, '{"retry_after":7}', { 'retry-after': '3' }), 3_000],
    [
      'the body when the header is unreadable',
      reply(429, '{"retry_after":7}', { 'retry-after': 'soon' }),
      7_000,
    ],
    ['the default for a body that is not JSON', reply(429, 'busy'), 60_000],
    ['the default for a body without the wait', reply(429, '{"ok":false}'), 60_000],
    ['the default for a negative wait', reply(429, '{"retry_after":-1}'), 60_000],
  ])('takes the wait from %s', async (_case, rateLimited, retryAfterMs) => {
    handler = rateLimited;

    expect(
      await fetchJson({ source: 'telegram', url, schema, limiter, readRetryAfterSeconds }),
    ).toEqual({ ok: false, error: { kind: 'rate-limited', retryAfterMs } });
  });

  it('ignores a wait in the body when the source does not read it', async () => {
    handler = reply(429, '{"retry_after":7}');

    expect(await fetchItem()).toEqual({
      ok: false,
      error: { kind: 'rate-limited', retryAfterMs: 60_000 },
    });
  });

  it('sends nothing during the pause and counts it as one failure', async () => {
    handler = reply(429, '', { 'retry-after': '120' });
    await fetchItem();

    const second = await fetchItem();

    expect(second).toMatchObject({ ok: false, error: { kind: 'rate-limited' } });
    expect(requests).toHaveLength(1);
    expect(recorded).toEqual(['jolpica: Rate limited, retry in 120 s']);
  });
});

describe('quota reported in the headers', () => {
  const readQuotaPauseSeconds = (headers: Headers): number | undefined => {
    const pause = headers.get('x-quota-pause');
    return pause === null ? undefined : Number(pause);
  };
  const fetchWithQuota = () =>
    fetchJson({ source: 'football_data', url, schema, limiter, readQuotaPauseSeconds });
  const data = { id: 1, name: 'first' };

  it('pauses the source after a success, which is still returned', async () => {
    handler = reply(200, JSON.stringify(data), { 'x-quota-pause': '30' });

    expect(await fetchWithQuota()).toEqual({ ok: true, data });
    expect(await fetchWithQuota()).toMatchObject({ ok: false, error: { kind: 'rate-limited' } });
    expect(requests).toHaveLength(1);
    expect(recorded).toEqual(['football_data: ok']);
  });

  it('pauses the source after an error status', async () => {
    handler = reply(503, 'maintenance', { 'x-quota-pause': '30' });

    expect(await fetchWithQuota()).toMatchObject({ error: { kind: 'http-status' } });
    expect(await fetchWithQuota()).toMatchObject({ error: { kind: 'rate-limited' } });
    expect(requests).toHaveLength(1);
  });

  it.each<[string, Record<string, string>]>([
    ['the quota is not used up', {}],
    ['the value is unreadable', { 'x-quota-pause': 'soon' }],
  ])('does not pause when %s', async (_case, headers) => {
    handler = reply(200, JSON.stringify(data), headers);

    await fetchWithQuota();

    expect(await fetchWithQuota()).toEqual({ ok: true, data });
  });

  it.each<[string, Record<string, string>, number]>([
    ['the quota headers without Retry-After', { 'x-quota-pause': '30' }, 30_000],
    ['Retry-After over the quota headers', { 'x-quota-pause': '30', 'retry-after': '5' }, 5_000],
  ])('takes the wait after a 429 from %s', async (_case, headers, retryAfterMs) => {
    handler = reply(429, '', headers);

    expect(await fetchWithQuota()).toEqual({
      ok: false,
      error: { kind: 'rate-limited', retryAfterMs },
    });
  });
});

describe('abort by the caller', () => {
  it('rejects and is not counted against the source', async () => {
    const controller = new AbortController();
    handler = () => {
      controller.abort();
    };

    await expect(fetchItem({ signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(recorded).toEqual([]);
  });
});

it('describes a pause in whole seconds', () => {
  expect(describeIntegrationError({ kind: 'rate-limited', retryAfterMs: 1_001 })).toBe(
    'Rate limited, retry in 2 s',
  );
});

describe('headers and private bodies', () => {
  it.each([
    ['a success', validReply],
    ['an error status', reply(503, 'maintenance')],
  ])('hands over the response headers of %s', async (_case, answer) => {
    handler = (request, response) => {
      response.setHeader('x-call-cost', '3');
      answer(request, response);
    };
    const costs: (string | null)[] = [];

    await fetchJson({
      source: 'open_meteo',
      url,
      schema,
      limiter,
      onResponseHeaders: (headers) => costs.push(headers.get('x-call-cost')),
    });

    expect(costs).toEqual(['3']);
  });

  it.each([
    ['is logged with the failure', false],
    ['stays out of the log when it is private', true],
  ])('a sample of the body %s', async (_case, isBodyPrivate) => {
    handler = reply(200, '{"place":"home"}');

    await fetchJson({ source: 'open_meteo', url, schema, limiter, isBodyPrivate });

    expect(logged).toHaveLength(1);
    expect(inspect(logged).includes('home')).toBe(!isBodyPrivate);
  });
});
