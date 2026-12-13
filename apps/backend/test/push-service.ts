import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { PushTransport } from '../src/modules/push/sender.ts';

type ReceivedPush = {
  readonly method: string | undefined;
  readonly path: string | undefined;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
};

type PushServiceReply = {
  readonly status: number;
  readonly body?: string;
  readonly headers?: Readonly<Record<string, string>>;
};

/** Path and query of an endpoint, the part a push service sees as the request target. */
const requestTargetOf = (endpoint: string): string => {
  const { pathname, search } = new URL(endpoint);
  return pathname + search;
};

/**
 * A push service on localhost. `transport` sends requests there instead of to the host of the
 * endpoint, so tests use real, allowlisted endpoints without touching the network.
 */
export const startFakePushService = async () => {
  const received: ReceivedPush[] = [];
  const replies = new Map<string, PushServiceReply>();
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const { method, url: path, headers } = request;
      received.push({ method, path, headers, body: Buffer.concat(chunks) });
      const reply = replies.get(path ?? '') ?? { status: 201 };
      response.writeHead(reply.status, reply.headers);
      response.end(reply.body);
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('fake push service has no TCP address');
  }
  const origin = `http://127.0.0.1:${String(address.port)}`;
  const transport: PushTransport = (endpoint, init) =>
    fetch(`${origin}${requestTargetOf(endpoint)}`, init);

  return {
    received,
    transport,
    /** Answer for one endpoint from now on; every other endpoint accepts pushes with 201. */
    replyTo: (endpoint: string, reply: PushServiceReply) => {
      replies.set(requestTargetOf(endpoint), reply);
    },
    reset: () => {
      received.length = 0;
      replies.clear();
    },
    stop: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
};

const hkdf = (input: {
  readonly salt: Buffer;
  readonly key: Buffer;
  readonly info: Buffer;
  readonly length: number;
}) => Buffer.from(hkdfSync('sha256', input.key, input.salt, input.info, input.length));

/** Keys of a subscribed browser, which can decrypt what it receives (RFC 8291, `aes128gcm`). */
export const createPushReceiver = () => {
  const ecdh = createECDH('prime256v1');
  const publicKey = ecdh.generateKeys();
  const authSecret = randomBytes(16);
  return {
    p256dh: publicKey.toString('base64url'),
    auth: authSecret.toString('base64url'),
    /** Plain text of a one-record message (RFC 8188 §2). */
    decrypt: (body: Buffer): string => {
      const salt = body.subarray(0, 16);
      const keyIdLength = body.readUInt8(20);
      const senderKey = body.subarray(21, 21 + keyIdLength);
      const record = body.subarray(21 + keyIdLength);
      const key = hkdf({
        salt: authSecret,
        key: ecdh.computeSecret(senderKey),
        info: Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, senderKey]),
        length: 32,
      });
      const contentKey = hkdf({
        salt,
        key,
        info: Buffer.from('Content-Encoding: aes128gcm\0'),
        length: 16,
      });
      const nonce = hkdf({
        salt,
        key,
        info: Buffer.from('Content-Encoding: nonce\0'),
        length: 12,
      });
      const decipher = createDecipheriv('aes-128-gcm', contentKey, nonce);
      decipher.setAuthTag(record.subarray(-16));
      const padded = Buffer.concat([decipher.update(record.subarray(0, -16)), decipher.final()]);
      // The text ends with the delimiter of the last record, 0x02, and optional zero padding.
      return padded.subarray(0, padded.lastIndexOf(2)).toString('utf8');
    },
  };
};
