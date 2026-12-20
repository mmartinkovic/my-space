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

/** An error Telegram met when it last failed to deliver an update to the webhook. */
export const telegramDeliveryErrorSchema = z.object({
  at: z.iso.datetime(),
  /** Telegram's own wording, in English. */
  message: z.string(),
});

/** Updates waiting at Telegram until it can deliver them. */
const pendingUpdateCountSchema = z.int().nonnegative();

/**
 * `GET /api/telegram/status` — whether the messages sent to the bot reach this app:
 * `not-configured` — the server lacks the bot token, the webhook secret or the allowed chat;
 * `unreachable` — no usable answer from Telegram, also when it refused the token or asked to wait;
 * `registered` — Telegram delivers to this app; `lastDeliveryError` can be older than the last
 * successful delivery, `null` = none since the webhook was set;
 * `other-url` — Telegram delivers to another address, which is not named;
 * `not-registered` — the bot has no webhook.
 */
export const telegramStatusResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('not-configured') }),
  z.object({ status: z.literal('unreachable') }),
  z.object({
    status: z.literal('registered'),
    pendingUpdateCount: pendingUpdateCountSchema,
    lastDeliveryError: telegramDeliveryErrorSchema.nullable(),
  }),
  z.object({
    status: z.literal('other-url'),
    pendingUpdateCount: pendingUpdateCountSchema,
  }),
  z.object({
    status: z.literal('not-registered'),
    pendingUpdateCount: pendingUpdateCountSchema,
  }),
]);

export type TelegramDeliveryError = z.infer<typeof telegramDeliveryErrorSchema>;
export type TelegramStatusResponse = z.infer<typeof telegramStatusResponseSchema>;
export type TelegramTestFailureReason = z.infer<typeof telegramTestFailureReasonSchema>;
export type TelegramTestResponse = z.infer<typeof telegramTestResponseSchema>;
