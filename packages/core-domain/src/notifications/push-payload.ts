/** One notification as Web Push shows it, rendered (spoiler filter and language) by the caller. */
export type PushContent = {
  /** Cut to 100 characters; must not be blank, a push without a title is not shown. */
  readonly title: string;
  /** Cut so that the whole payload stays below 2 KB. */
  readonly body: string;
  /** Absolute URL opened by a tap: the parser has no base to resolve a relative one against. */
  readonly navigate: string;
  /** Language of the text (BCP 47), for screen readers. */
  readonly lang: string;
  /** New number on the app icon, 0 clears it; without it the badge stays as it is. */
  readonly appBadge?: number;
};

/** "Keep payloads < 2 KB" (DATA-SOURCES.md §7); push services accept at least 4096 encrypted bytes. */
export const pushPayloadMaxBytes = 2_047;

/** The value that marks a push message as declarative (RFC 8030 as a number). */
const declarativeWebPushMarker = 8030;

const titleMaxLength = 100;
const ellipsis = '…';

/** An absolute http(s) URL already in its serialised, printable ASCII form. */
const absoluteUrlPattern = /^https?:\/\/[\x21-\x7E]+$/;

const defaultTtlSeconds = 12 * 60 * 60;
/** Longest storage time every push service accepts (FCM: 28 days, APNs: 30 days). */
const maxTtlSeconds = 28 * 24 * 60 * 60;

/** Bytes of one character (code point) in UTF-8; `core-*` has no `TextEncoder`. */
const utf8BytesOf = (character: string): number => {
  const codePoint = character.codePointAt(0) ?? 0;
  if (codePoint < 0x80) {
    return 1;
  }
  if (codePoint < 0x8_00) {
    return 2;
  }
  return codePoint < 0x1_00_00 ? 3 : 4;
};

/** Size of a JSON text in UTF-8; `JSON.stringify` escapes lone surrogates, so none occur here. */
const jsonBytes = (json: string): number =>
  Array.from(json).reduce((total, character) => total + utf8BytesOf(character), 0);

const truncateTitle = (title: string): string => {
  const characters = Array.from(title);
  return characters.length <= titleMaxLength
    ? title
    : characters.slice(0, titleMaxLength - 1).join('') + ellipsis;
};

/** The longest start of `text` whose JSON form, with "…" appended, takes at most `maxBytes`. */
const truncateToJsonBytes = (text: string, maxBytes: number): string => {
  let remaining = maxBytes - jsonBytes(ellipsis);
  let kept = '';
  for (const character of text) {
    // The JSON form of one character without its quotes: escapes take more than one byte.
    remaining -= jsonBytes(JSON.stringify(character)) - 2;
    if (remaining < 0) {
      break;
    }
    kept += character;
  }
  return kept + ellipsis;
};

/**
 * Serialises a notification as a Declarative Web Push message (ADR 0006): iOS/iPadOS 18.4+ shows
 * it without a service worker. Elsewhere the service worker gets the same JSON in its `push`
 * event and can pass `notification` to `showNotification(title, options)` as it is: browsers
 * without declarative push drop `navigate` there, so the URL is repeated in `data`, which the
 * `notificationclick` handler can read.
 */
export const buildPushPayload = ({
  title,
  body,
  navigate,
  lang,
  appBadge,
}: PushContent): string => {
  if (title.trim() === '') {
    throw new RangeError('Push title must not be blank');
  }
  if (!absoluteUrlPattern.test(navigate)) {
    throw new RangeError('Push navigate must be an absolute http(s) URL');
  }
  if (appBadge !== undefined && (!Number.isSafeInteger(appBadge) || appBadge < 0)) {
    throw new RangeError('Push app badge must be a non-negative integer');
  }
  const serialise = (shownBody: string) =>
    JSON.stringify({
      web_push: declarativeWebPushMarker,
      notification: {
        title: truncateTitle(title),
        body: shownBody,
        lang,
        navigate,
        data: { navigate },
      },
      ...(appBadge !== undefined && { app_badge: appBadge }),
    });

  const payload = serialise(body);
  if (jsonBytes(payload) <= pushPayloadMaxBytes) {
    return payload;
  }
  const bodyMaxBytes = pushPayloadMaxBytes - jsonBytes(serialise(''));
  if (bodyMaxBytes < jsonBytes(ellipsis)) {
    throw new RangeError('Push navigate URL leaves no room for the notification text');
  }
  return serialise(truncateToJsonBytes(body, bodyMaxBytes));
};

export type PushTtlQuery = {
  readonly now: Date;
  /** `null` = the notification never goes stale. */
  readonly expiresAt: Date | null;
};

/**
 * How long a push service may keep an undelivered push, in whole seconds: until the notification
 * expires, 12 hours without an expiry, at most 28 days. At least 1, because APNs refuses 0.
 */
export const pushTtlSeconds = ({ now, expiresAt }: PushTtlQuery): number => {
  if (expiresAt === null) {
    return defaultTtlSeconds;
  }
  const seconds = Math.floor((expiresAt.getTime() - now.getTime()) / 1_000);
  if (Number.isNaN(seconds)) {
    throw new RangeError('Invalid date in push TTL query');
  }
  return Math.min(Math.max(seconds, 1), maxTtlSeconds);
};
