import { describe, expect, it } from 'vitest';
import {
  escapeIcalText,
  foldIcalLine,
  formatIcalDateTime,
  icalUid,
  writeIcalCalendar,
  type IcalCalendar,
  type IcalEvent,
} from './writer.ts';

type ContentLine = {
  readonly name: string;
  readonly params: readonly string[];
  readonly value: string;
};

type Component = {
  readonly name: string;
  readonly properties: readonly ContentLine[];
  readonly components: readonly Component[];
};

const octets = (text: string): number => Buffer.byteLength(text, 'utf8');

const unescapeText = (value: string): string =>
  value.replaceAll(/\\(.)/g, (sequence: string, escaped: string) => {
    switch (escaped) {
      case '\\':
      case ';':
      case ',':
        return escaped;
      case 'n':
      case 'N':
        return '\n';
      default:
        throw new Error(`invalid escape ${sequence}`);
    }
  });

/**
 * A strict reader for the subset the writer produces (RFC 5545 §3.1, §3.4, §3.6): CRLF only,
 * physical lines of at most 75 octets, folding, nesting and the properties each component must
 * carry exactly once.
 */
const parseIcal = (text: string): Component => {
  if (!text.endsWith('\r\n') || /\r(?!\n)|(?<!\r)\n/.test(text)) {
    throw new Error('lines must end with CRLF');
  }
  const physicalLines = text.slice(0, -2).split('\r\n');
  for (const line of physicalLines) {
    if (octets(line) > 75 || !line.isWellFormed()) {
      throw new Error(`bad physical line: ${line}`);
    }
  }
  const contentLines = text
    .replaceAll(/\r\n[ \t]/g, '')
    .slice(0, -2)
    .split('\r\n')
    .map((line): ContentLine => {
      const match = /^([A-Z][A-Z0-9-]*)((?:;[A-Z-]+=[^;:"]*)*):(.*)$/.exec(line);
      if (match === null) {
        throw new Error(`bad content line: ${line}`);
      }
      const [, name = '', params = '', value = ''] = match;
      return { name, params: params.split(';').slice(1), value };
    });

  const required: Record<string, readonly string[]> = {
    VCALENDAR: ['PRODID', 'VERSION'],
    VEVENT: ['UID', 'DTSTAMP', 'DTSTART'],
  };
  const stack: { name: string; properties: ContentLine[]; components: Component[] }[] = [];
  let root: Component | undefined;
  for (const line of contentLines) {
    if (line.name === 'BEGIN') {
      stack.push({ name: line.value, properties: [], components: [] });
      continue;
    }
    const current = stack.at(-1);
    if (current === undefined || root !== undefined) {
      throw new Error(`content outside a component: ${line.name}`);
    }
    if (line.name !== 'END') {
      current.properties.push(line);
      continue;
    }
    if (line.value !== current.name) {
      throw new Error(`END:${line.value} closes ${current.name}`);
    }
    for (const property of required[current.name] ?? []) {
      if (current.properties.filter(({ name }) => name === property).length !== 1) {
        throw new Error(`${current.name} needs exactly one ${property}`);
      }
    }
    stack.pop();
    const parent = stack.at(-1);
    if (parent === undefined) {
      root = current;
    } else {
      parent.components.push(current);
    }
  }
  if (root === undefined || stack.length > 0) {
    throw new Error('unbalanced components');
  }
  return root;
};

const propertyValue = (component: Component, name: string): string | undefined =>
  component.properties.find((property) => property.name === name)?.value;

const match: IcalEvent = {
  kind: 'sport',
  id: '0b9f6c1e-4c1a-4a52-9d1e-2f6d3c7a8b90',
  summary: '⚽ Liverpool – Arsenal (PL)',
  start: new Date('2026-03-01T16:30:00Z'),
  end: new Date('2026-03-01T18:30:00Z'),
  lastModified: new Date('2026-02-20T08:15:42.123Z'),
  cancelled: false,
};

const session: IcalEvent = {
  kind: 'sport',
  id: '5d2e8f4a-7b3c-4e1d-8a9f-6c0b1d2e3f4a',
  summary: '🏎️ Kvalifikácia · VC Monaka',
  start: new Date('2026-06-06T14:00:00Z'),
  end: new Date('2026-06-06T15:00:00Z'),
  lastModified: new Date('2026-05-30T10:00:00Z'),
  cancelled: true,
};

const sportsCalendar: IcalCalendar = {
  name: 'Šport',
  domain: 'dashboard.example.org',
  events: [match, session],
};

const knownGoodSportsFeed = [
  'BEGIN:VCALENDAR',
  'PRODID:-//projectu//ical-feed//EN',
  'VERSION:2.0',
  'CALSCALE:GREGORIAN',
  'X-WR-CALNAME:Šport',
  'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
  'X-PUBLISHED-TTL:PT6H',
  'BEGIN:VEVENT',
  'UID:sport-0b9f6c1e-4c1a-4a52-9d1e-2f6d3c7a8b90@dashboard.example.org',
  'DTSTAMP:20260220T081542Z',
  'DTSTART:20260301T163000Z',
  'DTEND:20260301T183000Z',
  'SUMMARY:⚽ Liverpool – Arsenal (PL)',
  'LAST-MODIFIED:20260220T081542Z',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:sport-5d2e8f4a-7b3c-4e1d-8a9f-6c0b1d2e3f4a@dashboard.example.org',
  'DTSTAMP:20260530T100000Z',
  'DTSTART:20260606T140000Z',
  'DTEND:20260606T150000Z',
  'SUMMARY:🏎️ Kvalifikácia · VC Monaka',
  'STATUS:CANCELLED',
  'LAST-MODIFIED:20260530T100000Z',
  'END:VEVENT',
  'END:VCALENDAR',
  '',
].join('\r\n');

describe('writeIcalCalendar', () => {
  it('writes the known-good sports feed byte for byte', () => {
    expect(writeIcalCalendar(sportsCalendar)).toBe(knownGoodSportsFeed);
  });

  it('writes a file the strict reader accepts, with the calendar hints', () => {
    const calendar = parseIcal(writeIcalCalendar(sportsCalendar));

    expect(calendar.name).toBe('VCALENDAR');
    expect(propertyValue(calendar, 'CALSCALE')).toBe('GREGORIAN');
    expect(propertyValue(calendar, 'X-PUBLISHED-TTL')).toBe('PT6H');
    expect(calendar.properties).toContainEqual({
      name: 'REFRESH-INTERVAL',
      params: ['VALUE=DURATION'],
      value: 'PT6H',
    });
    expect(calendar.components.map(({ name }) => name)).toEqual(['VEVENT', 'VEVENT']);
  });

  it('writes an empty calendar when there are no events', () => {
    const calendar = parseIcal(writeIcalCalendar({ ...sportsCalendar, events: [] }));

    expect(calendar.components).toEqual([]);
  });

  it('round-trips summaries and the calendar name through folding and escaping', () => {
    const summary = '📚 [PRPR] Zadanie 3; časť A, B \\ C\nďalší riadok – ľščťžýáíé '
      .repeat(4)
      .trim();
    const name = 'Škola; ZS, 2026\\27';
    const deadline: IcalEvent = {
      ...match,
      kind: 'deadline',
      summary,
    };

    const calendar = parseIcal(
      writeIcalCalendar({ name, domain: 'dashboard.example.org', events: [deadline] }),
    );
    const [event] = calendar.components;

    expect(unescapeText(propertyValue(calendar, 'X-WR-CALNAME') ?? '')).toBe(name);
    expect(event && unescapeText(propertyValue(event, 'SUMMARY') ?? '')).toBe(summary);
  });

  it('marks only cancelled events and leaves DTEND out of instant events', () => {
    const instant: IcalEvent = { ...match, end: match.start };
    const reversed: IcalEvent = { ...match, end: new Date('2026-03-01T16:00:00Z') };

    const [cancelled, kept, instantEvent, reversedEvent] = parseIcal(
      writeIcalCalendar({ ...sportsCalendar, events: [session, match, instant, reversed] }),
    ).components;

    expect(cancelled && propertyValue(cancelled, 'STATUS')).toBe('CANCELLED');
    expect(kept && propertyValue(kept, 'STATUS')).toBeUndefined();
    expect(instantEvent && propertyValue(instantEvent, 'DTEND')).toBeUndefined();
    expect(reversedEvent && propertyValue(reversedEvent, 'DTEND')).toBeUndefined();
  });

  it('keeps the UID stable when the event changes and distinct across kinds', () => {
    const changed: IcalEvent = {
      ...match,
      summary: '⚽ Liverpool – Arsenal (FA Cup)',
      start: new Date('2026-03-02T20:00:00Z'),
      end: new Date('2026-03-02T22:00:00Z'),
      lastModified: new Date('2026-02-28T09:00:00Z'),
      cancelled: true,
    };
    const uidOf = (event: IcalEvent): string | undefined => {
      const [component] = parseIcal(
        writeIcalCalendar({ ...sportsCalendar, events: [event] }),
      ).components;
      return component && propertyValue(component, 'UID');
    };

    expect(uidOf(changed)).toBe(uidOf(match));
    expect(uidOf({ ...match, kind: 'deadline' })).not.toBe(uidOf(match));
    expect(writeIcalCalendar(sportsCalendar)).toBe(writeIcalCalendar(sportsCalendar));
  });
});

describe('foldIcalLine', () => {
  it.each<[string, string, readonly string[]]>([
    ['a line of exactly 75 octets', 'A'.repeat(75), ['A'.repeat(75)]],
    ['a line of 76 octets', 'A'.repeat(76), ['A'.repeat(75), ' A']],
    [
      'a 2-octet character that would end at octet 76',
      `${'A'.repeat(74)}č`,
      ['A'.repeat(74), ' č'],
    ],
    [
      'a 3-octet character that would cross octet 75',
      `${'A'.repeat(73)}–B`,
      ['A'.repeat(73), ' –B'],
    ],
    [
      'a 4-octet character (surrogate pair) that would cross octet 75',
      `${'A'.repeat(72)}🏎B`,
      ['A'.repeat(72), ' 🏎B'],
    ],
    [
      'continuations that count their leading space',
      'B'.repeat(75 + 74 + 1),
      ['B'.repeat(75), ` ${'B'.repeat(74)}`, ' B'],
    ],
    ['an empty line', '', ['']],
  ])('folds %s', (_case, line, expected) => {
    expect(foldIcalLine(line).split('\r\n')).toEqual(expected);
  });

  it('never cuts a character and unfolds back to the original', () => {
    const line = `SUMMARY:${'ľščťž–⚽🏎️ '.repeat(30)}`;

    const folded = foldIcalLine(line);
    const physicalLines = folded.split('\r\n');

    expect(physicalLines.length).toBeGreaterThan(1);
    for (const physical of physicalLines) {
      expect(octets(physical)).toBeLessThanOrEqual(75);
      expect(physical.isWellFormed()).toBe(true);
    }
    expect(physicalLines.slice(1).every((physical) => physical.startsWith(' '))).toBe(true);
    expect(folded.replaceAll('\r\n ', '')).toBe(line);
  });
});

describe('escapeIcalText', () => {
  it.each<[string, string, string]>([
    ['plain text', 'Liverpool – Arsenal', 'Liverpool – Arsenal'],
    ['a backslash', 'a\\b', 'a\\\\b'],
    ['a semicolon', 'a;b', 'a\\;b'],
    ['a comma', 'a,b', 'a\\,b'],
    ['a colon (not escaped)', 'a:b', 'a:b'],
    ['an LF', 'a\nb', 'a\\nb'],
    ['a CRLF as one line break', 'a\r\nb', 'a\\nb'],
    ['a bare CR', 'a\rb', 'a\\nb'],
    ['an escape-looking sequence', '\\n', '\\\\n'],
    ['other control characters', 'a\u0000b\u0007c\u001Bd\u007Fe', 'abcde'],
    ['a tab (kept)', 'a\tb', 'a\tb'],
  ])('escapes %s', (_case, text, expected) => {
    expect(escapeIcalText(text)).toBe(expected);
  });
});

describe('formatIcalDateTime', () => {
  it.each<[string, Date, string]>([
    ['a UTC instant', new Date('2026-03-01T16:30:00Z'), '20260301T163000Z'],
    ['milliseconds dropped', new Date('2026-12-31T23:59:59.999Z'), '20261231T235959Z'],
    ['an offset converted to UTC', new Date('2026-07-01T02:00:00+02:00'), '20260701T000000Z'],
  ])('formats %s', (_case, date, expected) => {
    expect(formatIcalDateTime(date)).toBe(expected);
  });

  it.each<[string, Date]>([
    ['an invalid date', new Date(Number.NaN)],
    ['a five-digit year', new Date('+010000-01-01T00:00:00Z')],
  ])('rejects %s', (_case, date) => {
    expect(() => formatIcalDateTime(date)).toThrow(RangeError);
  });
});

describe('icalUid', () => {
  it('is <kind>-<id>@<domain>', () => {
    expect(icalUid({ kind: 'deadline', id: 'abc', domain: 'dashboard.example.org' })).toBe(
      'deadline-abc@dashboard.example.org',
    );
  });
});
