/**
 * Message text for `parse_mode: "HTML"` (DATA-SOURCES.md §6 "HTML formatting"). Telegram accepts
 * only a few tags and requires every `<`, `>` and `&` outside a tag or entity to be escaped, so
 * messages are built with the `tgHtml` template tag, which escapes everything interpolated into it.
 * The tag is not called `html` on purpose: Prettier would format such templates as HTML and change
 * their whitespace, which Telegram shows as it is.
 */

/** Text of a message, counted after entity parsing (`sendMessage`, `editMessageText`). */
export const telegramTextMaxLength = 4096;

const ellipsis = '…';

const markup: unique symbol = Symbol('TelegramHtml');

/** HTML that is safe to send: built only by `tgHtml`, so every interpolated value is escaped. */
export type TelegramHtml = { readonly [markup]: string };

/** Values that can be put into `tgHtml`; plain strings and numbers are escaped. */
export type HtmlValue = string | number | TelegramHtml;

const entities: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

/**
 * Escapes text for Telegram HTML. `&quot;` is one of the four named entities Telegram supports and
 * keeps text safe inside a double-quoted attribute such as `href`.
 */
export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (character) => entities[character] ?? character);

const isMarkup = (value: HtmlValue): value is TelegramHtml => typeof value === 'object';

/**
 * Builds message HTML: the literal parts are written by us and kept as they are, every value is
 * escaped unless it is already `TelegramHtml`.
 *
 * @example tgHtml`<b>${title}</b>\n${details}`
 */
export const tgHtml = (
  literals: TemplateStringsArray,
  ...values: readonly HtmlValue[]
): TelegramHtml => ({
  [markup]: literals.reduce((result, literal, index) => {
    const value = values[index - 1];
    if (value === undefined) {
      return result + literal;
    }
    return result + (isMarkup(value) ? value[markup] : escapeHtml(String(value))) + literal;
  }),
});

/** The string to send as `text`. */
export const renderHtml = (message: TelegramHtml): string => message[markup];

/**
 * Shortens plain text (before it goes into `tgHtml`) to at most `maxLength` UTF-16 code units, ending
 * with "…" when something was cut. Telegram counts entities in UTF-16 code units, so the limit is
 * met even for emoji; a surrogate pair is never split.
 */
export const truncateText = (text: string, maxLength = telegramTextMaxLength): string => {
  if (text.length <= maxLength) {
    return text;
  }
  if (maxLength < ellipsis.length) {
    return '';
  }
  let end = maxLength - ellipsis.length;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd8_00 && last <= 0xdb_ff) {
    end -= 1;
  }
  return text.slice(0, end) + ellipsis;
};
