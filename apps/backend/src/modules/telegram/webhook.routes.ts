import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import type { TelegramUpdateRepository } from './update.repository.ts';
import {
  telegramUpdateSchema,
  type SupportedTelegramUpdate,
  type TelegramUpdateHandler,
} from './update.ts';

/** Dependencies of the webhook; absent without the `api` role or without its configuration. */
export type TelegramWebhookRoutesOptions = {
  /** `TELEGRAM_WEBHOOK_SECRET`, which Telegram repeats in every request. */
  readonly secret: string;
  /** `TELEGRAM_ALLOWED_CHAT_ID`: the owner's private chat, whose id is also the owner's user id. */
  readonly allowedChatId: number;
  readonly updates: TelegramUpdateRepository;
  readonly handleUpdate: TelegramUpdateHandler;
};

const secretHeader = 'x-telegram-bot-api-secret-token';

/** Telegram reads only the status; a body with a `method` would be executed as a Bot API call. */
const acknowledgementSchema = z.object({ ok: z.literal(true) });
const acknowledgement = { ok: true } as const;

const sha256 = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

/** Compares digests in constant time, so neither content nor length of the secret leaks. */
const createSecretCheck = (secret: string) => {
  const expected = sha256(secret);
  return (given: unknown): boolean =>
    typeof given === 'string' && timingSafeEqual(sha256(given), expected);
};

/**
 * Updates from Telegram (features/telegram-bot.md "Webhook handling"). The route is public and
 * exempt from the Origin check (SECURITY.md §4, §6): the secret header authenticates Telegram,
 * then only updates sent by the owner in the owner's chat are processed, each of them once.
 */
export const telegramWebhookRoutes: FastifyPluginCallbackZod<TelegramWebhookRoutesOptions> = (
  app,
  { secret, allowedChatId, updates, handleUpdate },
  done,
) => {
  const isSecret = createSecretCheck(secret);
  const isFromOwner = ({ chatId, fromId }: SupportedTelegramUpdate): boolean =>
    chatId === allowedChatId && fromId === allowedChatId;
  let foreignUpdates = 0;

  app.post(
    '/api/telegram/webhook',
    {
      // Before the body is read: a forged request learns nothing about the expected format.
      onRequest: (request, _reply, next) => {
        next(
          isSecret(request.headers[secretHeader])
            ? undefined
            : new AppError({ kind: 'unauthorized', message: 'Invalid webhook secret' }),
        );
      },
      schema: { body: telegramUpdateSchema, response: { 200: acknowledgementSchema } },
    },
    async (request, reply) => {
      const update = request.body;
      const { updateId, kind } = update;
      if (update.kind === 'unsupported') {
        request.log.info({ updateId }, 'telegram update of an unsupported type ignored');
        return acknowledgement;
      }
      if (!isFromOwner(update)) {
        foreignUpdates += 1;
        request.log.warn({ updateId, kind, foreignUpdates }, 'telegram update from a foreign chat');
        return acknowledgement;
      }

      const result = await updates.processOnce({
        updateId,
        run: (tx) => handleUpdate({ update, tx }),
      });
      if (result.status === 'duplicate') {
        request.log.info({ updateId, kind }, 'telegram update already processed');
        return acknowledgement;
      }
      request.log.info({ updateId, kind }, 'telegram update processed');

      // Telegram waits only for the acknowledgement, not for our own calls to the Bot API.
      reply.send(acknowledgement);
      try {
        await result.value?.();
      } catch (error: unknown) {
        request.log.error({ err: error, updateId, kind }, 'telegram reply failed');
      }
      return reply;
    },
  );

  done();
};
