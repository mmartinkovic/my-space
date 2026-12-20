/**
 * An `http(s)` scheme that does not continue another word or scheme (`xhttps://`,
 * `git+https://`), a host, and everything up to a character that ends a link in running text.
 */
const urlPattern =
  /(?<![\p{L}\p{N}_+])(?<scheme>https?):\/\/(?<rest>(?:[\p{L}\p{N}]|\[[\da-f:.]+\])[^\s<>"“”„«»`]*)/iu;

const trailingPunctuation: ReadonlySet<string> = new Set([
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  '…',
  "'",
  '‘',
  '’',
]);

const openingByClosing: ReadonlyMap<string, string> = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
]);

const countOf = (text: string, character: string): number => text.split(character).length - 1;

/**
 * Cuts the punctuation of the sentence around the link. A closing bracket stays when the link
 * itself opened it, as in `https://en.wikipedia.org/wiki/Port_(networking)`.
 */
const trimTrailingPunctuation = (link: string): string => {
  const unopened = new Map(
    [...openingByClosing].map(([closing, opening]) => [
      closing,
      countOf(link, closing) - countOf(link, opening),
    ]),
  );
  let end = link.length;
  while (end > 0) {
    const last = link.charAt(end - 1);
    const surplus = unopened.get(last) ?? 0;
    if (surplus > 0) {
      unopened.set(last, surplus - 1);
    } else if (!trailingPunctuation.has(last)) {
      break;
    }
    end -= 1;
  }
  return link.slice(0, end);
};

/**
 * The first `http(s)` link in a captured text, or `null`. The scheme is returned in lower case,
 * the rest as it was typed. The link is only displayed, never fetched (features/inbox.md).
 */
export const extractFirstUrl = (body: string): string | null => {
  const groups = urlPattern.exec(body)?.groups;
  const scheme = groups?.['scheme'];
  const rest = groups?.['rest'];
  if (scheme === undefined || rest === undefined) {
    return null;
  }
  return `${scheme.toLowerCase()}://${trimTrailingPunctuation(rest)}`;
};
