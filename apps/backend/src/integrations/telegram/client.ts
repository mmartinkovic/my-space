import { z } from 'zod';
import type { FetchJson, IntegrationResult } from '../http/fetch-json.ts';
import { createLimiter, type Limiter } from '../http/limiter.ts';
import { renderHtml, type TelegramHtml } from './html.ts';
import {
  readTelegramRetryAfter,
  telegramMessageSchema,
  telegramReceivedUpdateSchema,
  telegramResponseSchema,
  telegramWebhookInfoSchema,
} from './schemas.ts';

export const telegramApiUrl = new URL('https://api.telegram.org');

/** `<bot id>:<secret>` as issued by @BotFather; anything else could change the request path. */
const botTokenPattern = /^\d+:[\w-]+$/;

export const isTelegramBotToken = (value: string): boolean => botTokenPattern.test(value);

/**
 * Telegram allows about one message per second in a chat, with short bursts (DATA-SOURCES.md §6).
 * The single allowed chat gets one request per 1.1 s; callback answers share the bucket.
 */
export const createTelegramLimiter = (): Limiter =>
  createLimiter([{ burst: 1, intervalMs: 1_100 }]);

/** One button of an inline keyboard; `callbackData` is 1–64 bytes. */
export type InlineButton = { readonly text: string; readonly callbackData: string };
/** Rows of buttons shown under a message. */
export type InlineKeyboard = readonly (readonly InlineButton[])[];

export type SentMessage = { readonly messageId: number; readonly chatId: number };

/** Where Telegram delivers the bot's updates, and how that goes. */
export type WebhookInfo = {
  /** `null` when no webhook is set. */
  readonly url: string | null;
  /** Updates waiting at Telegram. */
  readonly pendingUpdateCount: number;
  /** The most recent failed delivery since the webhook was set, with Telegram's wording. */
  readonly lastError: { readonly at: Date; readonly message: string } | null;
};

export type GetWebhookInfoRequest = {
  /** Covers the request, not the wait for the limiter; by default the one of `fetchJson`. */
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
};

export type SendMessageRequest = {
  readonly chatId: number;
  /** At most `telegramTextMaxLength` characters after entity parsing (`truncateText`). */
  readonly text: TelegramHtml;
  readonly keyboard?: InlineKeyboard;
  readonly signal?: AbortSignal;
};

export type EditMessageTextRequest = SendMessageRequest & { readonly messageId: number };

export type AnswerCallbackQueryRequest = {
  readonly callbackQueryId: string;
  /** Shown at the top of the chat, 0–200 characters; nothing is shown without it. */
  readonly text?: string;
  readonly signal?: AbortSignal;
};

export type GetUpdatesRequest = {
  /**
   * A negative value returns that many of the newest waiting updates (at most 100) and makes
   * Telegram forget the older ones.
   */
  readonly offset: number;
  readonly signal?: AbortSignal;
};

/** An update waiting at Telegram; `message` is `null` for other update types. */
export type ReceivedUpdate = {
  readonly updateId: number;
  readonly message: {
    readonly chatId: number;
    /** `private`, `group`, `supergroup` or `channel`. */
    readonly chatType: string;
    readonly sentAt: Date;
  } | null;
};

export type SetWebhookRequest = {
  readonly url: URL;
  /** Telegram repeats it in a header of every webhook call, 1–256 characters of `A-Za-z0-9_-`. */
  readonly secretToken: string;
  readonly allowedUpdates: readonly string[];
  readonly dropPendingUpdates: boolean;
  readonly signal?: AbortSignal;
};

/** `command`: 1–32 characters of `a-z0-9_`, without the `/`; `description`: 1–256 characters. */
export type BotCommand = { readonly command: string; readonly description: string };

export type SetMyCommandsRequest = {
  /** The whole command menu of the bot, at most 100; it replaces the previous one. */
  readonly commands: readonly BotCommand[];
  readonly signal?: AbortSignal;
};

/** Outbound Bot API calls. Every message is sent with `parse_mode: "HTML"`. */
export type TelegramClient = {
  readonly getWebhookInfo: (
    request: GetWebhookInfoRequest,
  ) => Promise<IntegrationResult<WebhookInfo>>;
  readonly sendMessage: (request: SendMessageRequest) => Promise<IntegrationResult<SentMessage>>;
  readonly editMessageText: (
    request: EditMessageTextRequest,
  ) => Promise<IntegrationResult<SentMessage>>;
  readonly answerCallbackQuery: (
    request: AnswerCallbackQueryRequest,
  ) => Promise<IntegrationResult<null>>;
  /** Fails with HTTP status 409 while a webhook is set. */
  readonly getUpdates: (
    request: GetUpdatesRequest,
  ) => Promise<IntegrationResult<readonly ReceivedUpdate[]>>;
  readonly setWebhook: (request: SetWebhookRequest) => Promise<IntegrationResult<null>>;
  readonly setMyCommands: (request: SetMyCommandsRequest) => Promise<IntegrationResult<null>>;
};

export type TelegramClientOptions = {
  readonly fetchJson: FetchJson;
  /** Secret: it is part of every request URL, which `fetchJson` never logs. */
  readonly token: string;
  /** Tests point this at a local fake Bot API. */
  readonly apiUrl?: URL;
  /** One per process, shared by every call to Telegram. */
  readonly limiter?: Limiter;
};

const webhookInfoSchema = telegramResponseSchema(telegramWebhookInfoSchema).transform(
  ({ result }): WebhookInfo => ({
    url: result.url === '' ? null : result.url,
    pendingUpdateCount: result.pending_update_count,
    lastError:
      result.last_error_date === undefined || result.last_error_message === undefined
        ? null
        : { at: new Date(result.last_error_date * 1_000), message: result.last_error_message },
  }),
);
const sentMessageSchema = telegramResponseSchema(telegramMessageSchema).transform(
  ({ result }): SentMessage => ({ messageId: result.message_id, chatId: result.chat.id }),
);
const receivedUpdatesSchema = telegramResponseSchema(
  z.array(
    telegramReceivedUpdateSchema.transform(({ update_id: updateId, message }): ReceivedUpdate => ({
      updateId,
      message:
        message === undefined
          ? null
          : {
              chatId: message.chat.id,
              chatType: message.chat.type,
              sentAt: new Date(message.date * 1_000),
            },
    })),
  ),
).transform(({ result }) => result);
const trueSchema = telegramResponseSchema(z.literal(true)).transform(() => null);

const toReplyMarkup = (keyboard: InlineKeyboard | undefined) =>
  keyboard === undefined
    ? {}
    : {
        reply_markup: {
          inline_keyboard: keyboard.map((row) =>
            row.map(({ text, callbackData }) => ({ text, callback_data: callbackData })),
          ),
        },
      };

export const createTelegramClient = ({
  fetchJson,
  token,
  apiUrl = telegramApiUrl,
  limiter = createTelegramLimiter(),
}: TelegramClientOptions): TelegramClient => {
  if (!isTelegramBotToken(token)) {
    // The token itself stays out of the message.
    throw new Error('Telegram bot token has an unexpected format');
  }

  const call = <Schema extends z.ZodType>({
    method,
    body,
    schema,
    timeoutMs,
    signal,
  }: {
    readonly method: string;
    readonly body: Readonly<Record<string, unknown>>;
    readonly schema: Schema;
    readonly timeoutMs?: number | undefined;
    readonly signal: AbortSignal | undefined;
  }) =>
    fetchJson({
      source: 'telegram',
      // The leading slash keeps `bot<id>:` from being read as a URL scheme.
      url: new URL(`/bot${token}/${method}`, apiUrl),
      schema,
      limiter,
      body,
      readRetryAfterSeconds: readTelegramRetryAfter,
      ...(timeoutMs !== undefined && { timeoutMs }),
      ...(signal !== undefined && { signal }),
    });

  return {
    getWebhookInfo: ({ timeoutMs, signal }) =>
      call({ method: 'getWebhookInfo', body: {}, schema: webhookInfoSchema, timeoutMs, signal }),
    sendMessage: ({ chatId, text, keyboard, signal }) =>
      call({
        method: 'sendMessage',
        body: {
          chat_id: chatId,
          text: renderHtml(text),
          parse_mode: 'HTML',
          ...toReplyMarkup(keyboard),
        },
        schema: sentMessageSchema,
        signal,
      }),
    editMessageText: ({ chatId, messageId, text, keyboard, signal }) =>
      call({
        method: 'editMessageText',
        body: {
          chat_id: chatId,
          message_id: messageId,
          text: renderHtml(text),
          parse_mode: 'HTML',
          ...toReplyMarkup(keyboard),
        },
        schema: sentMessageSchema,
        signal,
      }),
    answerCallbackQuery: ({ callbackQueryId, text, signal }) =>
      call({
        method: 'answerCallbackQuery',
        body: { callback_query_id: callbackQueryId, ...(text !== undefined && { text }) },
        schema: trueSchema,
        signal,
      }),
    getUpdates: ({ offset, signal }) =>
      call({ method: 'getUpdates', body: { offset }, schema: receivedUpdatesSchema, signal }),
    setWebhook: ({ url, secretToken, allowedUpdates, dropPendingUpdates, signal }) =>
      call({
        method: 'setWebhook',
        body: {
          url: url.href,
          secret_token: secretToken,
          allowed_updates: allowedUpdates,
          drop_pending_updates: dropPendingUpdates,
        },
        schema: trueSchema,
        signal,
      }),
    setMyCommands: ({ commands, signal }) =>
      call({ method: 'setMyCommands', body: { commands }, schema: trueSchema, signal }),
  };
};
