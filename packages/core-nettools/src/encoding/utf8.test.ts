import { describe, expect, it } from 'vitest';
import { decodeUtf8, encodeUtf8 } from './utf8.ts';

describe('UTF-8', () => {
  it.each([
    ['empty text', '', []],
    ['U+0000', '\u{0}', [0x00]],
    ['U+007F, last of 1 byte', '\u{7f}', [0x7f]],
    ['U+0080, first of 2 bytes', '\u{80}', [0xc2, 0x80]],
    ['U+07FF, last of 2 bytes', '\u{7ff}', [0xdf, 0xbf]],
    ['U+0800, first of 3 bytes', '\u{800}', [0xe0, 0xa0, 0x80]],
    ['U+D7FF, last before the surrogates', '\u{d7ff}', [0xed, 0x9f, 0xbf]],
    ['U+E000, first after the surrogates', '\u{e000}', [0xee, 0x80, 0x80]],
    ['a leading byte order mark', '\u{feff}a', [0xef, 0xbb, 0xbf, 0x61]],
    ['U+FFFF, last of 3 bytes', '\u{ffff}', [0xef, 0xbf, 0xbf]],
    ['U+10000, first of 4 bytes', '\u{10000}', [0xf0, 0x90, 0x80, 0x80]],
    ['U+10FFFF, last code point', '\u{10ffff}', [0xf4, 0x8f, 0xbf, 0xbf]],
    ['several characters', 'č€a', [0xc4, 0x8d, 0xe2, 0x82, 0xac, 0x61]],
  ])('converts %s', (_, text, values) => {
    const bytes = Uint8Array.from(values);
    expect(encodeUtf8(text)).toEqual({ ok: true, value: bytes });
    expect(decodeUtf8(bytes)).toEqual({ ok: true, value: text });
  });

  it.each([
    ['a lone high surrogate', 'a\u{d83d}'],
    ['a lone low surrogate', '\u{de00}a'],
    ['a swapped pair', '\u{de00}\u{d83d}'],
  ])('refuses to encode %s', (_, text) => {
    expect(encodeUtf8(text)).toEqual({ ok: false, error: 'loneSurrogate' });
  });

  it.each([
    ['a continuation byte without a lead', [0x80]],
    ['a truncated 2-byte sequence', [0x61, 0xc4]],
    ['a truncated 3-byte sequence', [0xe2, 0x82]],
    ['a truncated 4-byte sequence', [0xf0, 0x9f, 0x98]],
    ['a lead followed by ASCII', [0xc4, 0x61]],
    ['a lead followed by another lead', [0xc4, 0xc4, 0x8d]],
    ['an overlong 2-byte form', [0xc0, 0xaf]],
    ['an overlong 3-byte form', [0xe0, 0x80, 0xaf]],
    ['an overlong 4-byte form', [0xf0, 0x80, 0x80, 0xaf]],
    ['an encoded surrogate', [0xed, 0xa0, 0x80]],
    ['a code point above U+10FFFF', [0xf4, 0x90, 0x80, 0x80]],
    ['a byte that never occurs in UTF-8', [0xff]],
  ])('refuses to decode %s', (_, values) => {
    expect(decodeUtf8(Uint8Array.from(values))).toEqual({ ok: false, error: 'invalidUtf8' });
  });
});
