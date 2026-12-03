import { createServer } from 'node:http';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { createJobRunner } from '../../jobs/boss.ts';
import { createHeartbeatJobs } from './heartbeat.job.ts';

type Ping = { readonly method: string | undefined; readonly url: string | undefined };
type Reply = { readonly status: number; readonly body: string };

const pingPath = '/00000000-0000-4000-8000-000000000000';
const accepted: Reply = { status: 200, body: 'OK' };

const pings: Ping[] = [];
let reply = accepted;

/** Stands in for hc-ping.com. */
const server = createServer((request, response) => {
  pings.push({ method: request.method, url: request.url });
  response.writeHead(reply.status, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(reply.body);
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('fake ping server has no TCP address');
}
const pingUrl = `http://127.0.0.1:${String(address.port)}${pingPath}`;

const database = await createTestDatabase();

afterAll(async () => {
  await database.drop();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  pings.length = 0;
  reply = accepted;
});

const runHeartbeat = async (signal: AbortSignal = new AbortController().signal) => {
  for (const job of createHeartbeatJobs({ pingUrl })) {
    await job.handler({ jobId: 'test', data: null, signal });
  }
};

describe('system.heartbeat', () => {
  it('pings the configured URL when the worker runs the job', async () => {
    const messages: string[] = [];
    const record = (_fields: object, message: string) => messages.push(message);
    const runner = createJobRunner({
      connectionString: database.url,
      definitions: createHeartbeatJobs({ pingUrl }),
      log: { info: record, warn: record, error: record },
      stopTimeoutMs: 1_000,
    });
    await runner.start();
    try {
      await runner.send('system.heartbeat');
      await expect.poll(() => messages, { timeout: 10_000 }).toContain('job completed');
    } finally {
      await runner.stop();
    }

    expect(pings[0]).toEqual({ method: 'GET', url: pingPath });
  });

  it('is not scheduled without a ping URL', () => {
    expect(createHeartbeatJobs({ pingUrl: undefined })).toEqual([]);
  });

  // Bodies as documented by Healthchecks.io; the first and third were also seen in real responses.
  it.each<Reply>([
    { status: 200, body: 'OK (not found)' },
    { status: 200, body: 'OK (rate limited)' },
    { status: 400, body: 'invalid url format' },
    { status: 503, body: '' },
  ])('fails when the ping is answered with $status "$body"', async (refusal) => {
    reply = refusal;

    await expect(runHeartbeat()).rejects.toThrow(
      `Healthchecks.io did not accept the heartbeat: ${String(refusal.status)} ${refusal.body}`,
    );
  });

  it('keeps the secret ping URL out of the error', async () => {
    reply = { status: 200, body: 'OK (not found)' };

    await expect(runHeartbeat()).rejects.not.toThrow(pingPath);
  });

  it('stops when the worker aborts the job', async () => {
    await expect(runHeartbeat(AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(pings).toEqual([]);
  });
});
