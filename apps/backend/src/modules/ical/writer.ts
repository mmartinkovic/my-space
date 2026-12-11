/**
 * Hand-written RFC 5545 subset for the subscribed feeds (features/ical-feed.md "Rules"): one
 * `VCALENDAR` with refresh hints and plain `VEVENT`s in UTC. The writer is pure and reads no
 * clock: `DTSTAMP` is the event's last change, so the same data always gives the same file.
 */

/** Source table of an event; the first part of its `UID`. */
export const icalEventKinds = ['sport', 'deadline'] as const;
export type IcalEventKind = (typeof icalEventKinds)[number];

export type IcalEvent = {
  readonly kind: IcalEventKind;
  /** Row id of the event; with `kind` and the domain it forms a `UID` that never changes. */
  readonly id: string;
  /** Schedule text only, never results, notes or amounts. */
  readonly summary: string;
  readonly start: Date;
  /** Not after `start` means an instant: `DTEND` is left out (RFC 5545 §3.6.1). */
  readonly end: Date;
  readonly lastModified: Date;
  readonly cancelled: boolean;
};

export type IcalCalendar = {
  /** Shown by calendar apps as the subscription's name (`X-WR-CALNAME`). */
  readonly name: string;
  /** Public host name of the app, the right-hand side of every `UID`. */
  readonly domain: string;
  readonly events: readonly IcalEvent[];
};

export const icalProductId = '-//projectu//ical-feed//EN';

/** Content lines are at most 75 octets long, CRLF excluded (RFC 5545 §3.1). */
const maxLineOctets = 75;
const lineBreak = '\r\n';
/** Hint for clients that honour it; iOS refreshes on its own schedule. */
const refreshInterval = 'PT6H';

const utf8Octets = (codePoint: number): number => {
  if (codePoint < 0x80) {
    return 1;
  }
  if (codePoint < 0x800) {
    return 2;
  }
  return codePoint < 0x10000 ? 3 : 4;
};

/**
 * Splits a content line into chunks of at most 75 octets, each continuation starting with one
 * space (which counts towards its 75). Splits only between code points, so a multi-byte UTF-8
 * character is never cut in half.
 */
export const foldIcalLine = (line: string): string => {
  const chunks: string[] = [];
  let chunk = '';
  let chunkOctets = 0;
  for (const character of line) {
    const octets = utf8Octets(character.codePointAt(0) ?? 0);
    if (chunkOctets + octets > maxLineOctets) {
      chunks.push(chunk);
      chunk = ' ';
      chunkOctets = 1;
    }
    chunk += character;
    chunkOctets += octets;
  }
  chunks.push(chunk);
  return chunks.join(lineBreak);
};

const tab = 0x09;
const lineFeed = 0x0a;
const firstPrintable = 0x20;
const deleteCharacter = 0x7f;

/** TEXT allows a tab and (escaped) line breaks but no other control character. */
const isAllowedInText = (character: string): boolean => {
  const codePoint = character.codePointAt(0) ?? 0;
  return (
    codePoint === tab ||
    codePoint === lineFeed ||
    (codePoint >= firstPrintable && codePoint !== deleteCharacter)
  );
};

/**
 * Escapes a TEXT value (RFC 5545 §3.3.11): backslash, semicolon, comma and line breaks. Other
 * control characters are not allowed in TEXT and are dropped; a tab is kept.
 */
export const escapeIcalText = (text: string): string =>
  Array.from(text.replaceAll(/\r\n|\r/g, '\n'))
    .filter(isAllowedInText)
    .join('')
    .replaceAll(/[\\;,\n]/g, (character) => (character === '\n' ? '\\n' : `\\${character}`));

/** UTC DATE-TIME in the `Z` form, e.g. `20260301T183000Z`; sub-second parts are dropped. */
export const formatIcalDateTime = (date: Date): string => {
  const year = date.getUTCFullYear();
  if (Number.isNaN(date.getTime()) || year < 1 || year > 9999) {
    throw new RangeError(`iCal date-time out of range: ${String(date.getTime())}`);
  }
  return date
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replaceAll(/[-:]/g, '');
};

export const icalUid = ({
  kind,
  id,
  domain,
}: {
  readonly kind: IcalEventKind;
  readonly id: string;
  readonly domain: string;
}): string => `${kind}-${id}@${domain}`;

const textProperty = (name: string, value: string): string => `${name}:${escapeIcalText(value)}`;

const eventLines = (event: IcalEvent, domain: string): string[] => {
  const lastModified = formatIcalDateTime(event.lastModified);
  return [
    'BEGIN:VEVENT',
    textProperty('UID', icalUid({ kind: event.kind, id: event.id, domain })),
    `DTSTAMP:${lastModified}`,
    `DTSTART:${formatIcalDateTime(event.start)}`,
    ...(event.end.getTime() > event.start.getTime()
      ? [`DTEND:${formatIcalDateTime(event.end)}`]
      : []),
    textProperty('SUMMARY', event.summary),
    ...(event.cancelled ? ['STATUS:CANCELLED'] : []),
    `LAST-MODIFIED:${lastModified}`,
    'END:VEVENT',
  ];
};

/** The whole `.ics` file: folded content lines, each ended by CRLF. */
export const writeIcalCalendar = (calendar: IcalCalendar): string => {
  const lines = [
    'BEGIN:VCALENDAR',
    `PRODID:${icalProductId}`,
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    textProperty('X-WR-CALNAME', calendar.name),
    `REFRESH-INTERVAL;VALUE=DURATION:${refreshInterval}`,
    `X-PUBLISHED-TTL:${refreshInterval}`,
    ...calendar.events.flatMap((event) => eventLines(event, calendar.domain)),
    'END:VCALENDAR',
  ];
  return lines.map((line) => `${foldIcalLine(line)}${lineBreak}`).join('');
};
