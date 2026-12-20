import { z } from 'zod';

/**
 * Why the Telegram test message was not delivered:
 * `rejected` — Telegram refused the request (wrong bot token, unknown chat, bot blocked);
 * `rate-limited` — Telegram asked the bot to wait, or that wait is not over yet;
 * `unreachable` — no usable answer (connection, timeout, Telegram error or unexpected answer).
 */
export const telegramTestFailureReasons = ['rejected', 'rate-limited', 'unreachable'] as const;

export const telegramTestFailureReasonSchema = z.enum(telegramTestFailureReasons);

/** `POST /api/telegram/test` — outcome of the test message to the allowed chat. */
export const telegramTestResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('delivered') }),
  z.object({ status: z.literal('failed'), reason: telegramTestFailureReasonSchema }),
]);

export type TelegramTestFailureReason = z.infer<typeof telegramTestFailureReasonSchema>;
export type TelegramTestResponse = z.infer<typeof telegramTestResponseSchema>;
