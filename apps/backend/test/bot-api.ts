import { createServer } from 'node:http';

type ReceivedCall = {
  /** Path of the request, which contains the bot token. */
  readonly path: string | undefined;
  readonly body: unknown;
};

type BotApiReply = { readonly status: number; readonly body: unknown };

/** The answer to a `sendMessage` that worked. */
export const sentMessageReply = ({
  messageId,
  chatId,
}: {
  readonly messageId: number;
  readonly chatId: number;
}): BotApiReply => ({
  status: 200,
  body: {
    ok: true,
    result: { message_id: messageId, chat: { id: chatId, type: 'private' }, date: 1_772_366_400 },
  },
});

/** A failed call, in the envelope of DATA-SOURCES.md §6. */
export const botApiErrorReply = ({
  status,
  description,
  retryAfterSeconds,
}: {
  readonly status: number;
  readonly description: string;
  readonly retryAfterSeconds?: number;
}): BotApiReply => ({
  status,
  body: {
    ok: false,
    error_code: status,
    description,
    ...(retryAfterSeconds !== undefined && { parameters: { retry_after: retryAfterSeconds } }),
  },
});

/** A Telegram Bot API on localhost; pass `url` as the `apiUrl` of the client. */
export const startFakeBotApi = async (initialReply: BotApiReply) => {
  const received: ReceivedCall[] = [];
  let reply = initialReply;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      received.push({ path: request.url, body });
      response.writeHead(reply.status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('fake Bot API has no TCP address');
  }

  return {
    url: new URL(`http://127.0.0.1:${String(address.port)}`),
    received,
    /** Answer to every call from now on. */
    replyWith: (next: BotApiReply) => {
      reply = next;
    },
    reset: () => {
      received.length = 0;
      reply = initialReply;
    },
    stop: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
};
