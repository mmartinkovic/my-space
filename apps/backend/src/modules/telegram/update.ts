import { z } from 'zod';
import type { Transaction } from '../../db/client.ts';

/** Chat and user ids have at most 52 significant bits, so they are safe integers. */
const telegramIdSchema = z.number().int();

const messageSchema = z.object({
  /** Absent for messages sent to channels. */
  from: z.object({ id: telegramIdSchema }).optional(),
  chat: z.object({ id: telegramIdSchema }),
  date: z.number().int().positive(),
  /** Absent for photos, stickers and other messages without text. */
  text: z.string().optional(),
});

const callbackQuerySchema = z.object({
  id: z.string().min(1),
  from: z.object({ id: telegramIdSchema }),
  /** Absent for buttons of inline messages, which the bot never sends. */
  message: z
    .object({ message_id: z.number().int(), chat: z.object({ id: telegramIdSchema }) })
    .optional(),
  /** Absent for game buttons, which the bot never sends. */
  data: z.string().optional(),
});

/**
 * The part of an `Update` the bot uses (DATA-SOURCES.md §6). Telegram adds fields at any time, so
 * unknown ones are dropped instead of refused; an update of another type becomes `unsupported`.
 */
export const telegramUpdateSchema = z
  .object({
    update_id: z.number().int().positive(),
    message: messageSchema.optional(),
    callback_query: callbackQuerySchema.optional(),
  })
  .transform(({ update_id: updateId, message, callback_query: callbackQuery }) => {
    if (message !== undefined) {
      return {
        kind: 'message' as const,
        updateId,
        chatId: message.chat.id,
        fromId: message.from?.id ?? null,
        text: message.text ?? null,
        sentAt: new Date(message.date * 1000),
      };
    }
    if (callbackQuery !== undefined) {
      return {
        kind: 'callback' as const,
        updateId,
        chatId: callbackQuery.message?.chat.id ?? null,
        fromId: callbackQuery.from.id,
        callbackQueryId: callbackQuery.id,
        messageId: callbackQuery.message?.message_id ?? null,
        data: callbackQuery.data ?? null,
      };
    }
    return { kind: 'unsupported' as const, updateId };
  });

export type TelegramUpdate = z.output<typeof telegramUpdateSchema>;

/** An update the bot can react to. */
export type SupportedTelegramUpdate = Exclude<TelegramUpdate, { readonly kind: 'unsupported' }>;

/** Work that must not run before the update is committed: sending the reply. */
export type AfterCommit = () => Promise<void>;

/**
 * Executes an update of the allowed chat. Its writes must use `tx`, which also records the update:
 * either both are stored or Telegram delivers the update again. Resolves with the reply to send
 * after the commit, or `undefined` for no reply.
 */
export type TelegramUpdateHandler = (input: {
  readonly update: SupportedTelegramUpdate;
  readonly tx: Transaction;
}) => Promise<AfterCommit | undefined>;

/** Handler for a bot without commands: updates are recorded and nothing is sent. */
export const ignoreTelegramUpdate: TelegramUpdateHandler = () => Promise.resolve(undefined);
