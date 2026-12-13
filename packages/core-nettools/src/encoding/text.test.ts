import { describe, expect, it } from 'vitest';
import { decodeText, encodeText, textEncodings } from './text.ts';

const slovakText = 'Žltý kôň';
const emojiText = '👍🏽';

describe('encodeText and decodeText', () => {
  it.each([
    ['base64', slovakText, 'xb1sdMO9IGvDtMWI'],
    ['base64', emojiText, '8J+RjfCfj70='],
    ['base64url', emojiText, '8J-RjfCfj70'],
    ['hex', slovakText, 'c5bd6c74c3bd206bc3b4c588'],
    ['hex', emojiText, 'f09f918df09f8fbd'],
    ['url', slovakText, '%C5%BDlt%C3%BD%20k%C3%B4%C5%88'],
    ['url', emojiText, '%F0%9F%91%8D%F0%9F%8F%BD'],
    ['url', 'a+b=c&d/e?f#g%', 'a%2Bb%3Dc%26d%2Fe%3Ff%23g%25'],
    ['url', "AZaz09-_.~!*'()", "AZaz09-_.~!*'()"],
  ] as const)('converts to %s: %s', (encoding, text, encoded) => {
    expect(encodeText(text, encoding)).toEqual({ ok: true, value: encoded });
    expect(decodeText(encoded, encoding)).toEqual({ ok: true, value: text });
  });

  describe.each(textEncodings)('%s', (encoding) => {
    it.each([
      ['empty text', ''],
      ['Slovak diacritics', 'Päťtýždňové vĺčatá nervózne štekajú na môjho ďatľa v tŕní'],
      ['emoji with a joiner', 'rodina 👨‍👩‍👧 🇸🇰'],
      ['line breaks and tabs', ' a\r\n\tb '],
      [
        'U+0000 to U+00FF',
        String.fromCodePoint(...Array.from({ length: 256 }, (_, value) => value)),
      ],
    ])('round-trips %s', (_, text) => {
      const encoded = encodeText(text, encoding);
      expect(encoded.ok && decodeText(encoded.value, encoding)).toEqual({ ok: true, value: text });
    });

    it('refuses a lone surrogate', () => {
      expect(encodeText('a\u{d83d}', encoding)).toEqual({ ok: false, error: 'loneSurrogate' });
    });
  });

  it.each([
    ['base64', 'Zm9v!', 'invalidCharacter'],
    ['base64', 'Z', 'invalidLength'],
    ['base64', 'Zg=', 'invalidPadding'],
    ['base64', '/w==', 'invalidUtf8'],
    ['base64url', '+/8', 'invalidCharacter'],
    ['base64url', '_w', 'invalidUtf8'],
    ['hex', 'xy', 'invalidCharacter'],
    ['hex', 'c5b', 'invalidLength'],
    ['hex', 'c5', 'invalidUtf8'],
    ['url', '100%', 'malformedPercent'],
    ['url', '%4', 'malformedPercent'],
    ['url', '%zz', 'malformedPercent'],
    ['url', '%C5', 'invalidUtf8'],
    ['url', '%C5č', 'invalidUtf8'],
    ['url', '%ED%A0%80', 'invalidUtf8'],
    ['url', 'a\u{d83d}', 'loneSurrogate'],
  ] as const)('rejects invalid %s "%s" with %s', (encoding, encoded, error) => {
    expect(decodeText(encoded, encoding)).toEqual({ ok: false, error });
  });

  it.each([
    ['characters that are not escaped', 'kôň 👍', 'kôň 👍'],
    ['lower-case escapes', '%c5%bd', 'Ž'],
    ['a plus sign as it is', 'a+b', 'a+b'],
    ['an escaped percent sign only once', '%2541', '%41'],
  ])('URL decoding keeps or accepts %s', (_, encoded, text) => {
    expect(decodeText(encoded, 'url')).toEqual({ ok: true, value: text });
  });
});
