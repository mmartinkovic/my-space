import { z } from 'zod';

/** A successful Bot API response: `{ ok: true, result }` (DATA-SOURCES.md §6). */
export const telegramResponseSchema = <Result extends z.ZodType>(result: Result) =>
  z.object({ ok: z.literal(true), result });

/** The fields of `Message` the app uses. */
export const telegramMessageSchema = z.object({
  message_id: z.number().int(),
  chat: z.object({ id: z.number().int() }),
  date: z.number().int().positive(),
});

/** The fields of `Update` that `telegram:whoami` needs; `message` is absent in other updates. */
export const telegramReceivedUpdateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      chat: z.object({ id: z.number().int(), type: z.string() }),
      date: z.number().int().positive(),
    })
    .optional(),
});

/** An unsuccessful response; `parameters.retry_after` says how long flood control lasts. */
export const telegramErrorSchema = z.object({
  ok: z.literal(false),
  error_code: z.number().int(),
  description: z.string(),
  parameters: z.object({ retry_after: z.number().int().nonnegative().optional() }).optional(),
});

/** Seconds to wait from the body of a `429`, if Telegram sent them. */
export const readTelegramRetryAfter = (json: unknown): number | undefined =>
  telegramErrorSchema.safeParse(json).data?.parameters?.retry_after;

/** Telegram's own explanation of a failed call (`Bad Request: …`), if the body holds one. */
export const readTelegramErrorDescription = (body: string): string | undefined => {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    // Not silent: the caller still reports the HTTP status; a proxy's HTML page explains nothing.
    return undefined;
  }
  return telegramErrorSchema.safeParse(json).data?.description;
};
