import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64, bytesToHex, hexToBytes } from './bytes.ts';

const bytesOf = (...values: number[]): Uint8Array => Uint8Array.from(values);

/** ASCII only, enough for the RFC vectors. */
const asciiBytes = (text: string): Uint8Array =>
  Uint8Array.from(text, (character) => character.charCodeAt(0));

const allByteValues = Uint8Array.from({ length: 256 }, (_, value) => value);

/** RFC 4648 §10: text, BASE64, BASE16 (there in upper case). */
const rfcVectors = [
  ['', '', ''],
  ['f', 'Zg==', '66'],
  ['fo', 'Zm8=', '666F'],
  ['foo', 'Zm9v', '666F6F'],
  ['foob', 'Zm9vYg==', '666F6F62'],
  ['fooba', 'Zm9vYmE=', '666F6F6261'],
  ['foobar', 'Zm9vYmFy', '666F6F626172'],
] as const;

describe('Base64', () => {
  it.each(rfcVectors)('converts the RFC 4648 vector "%s"', (text, base64) => {
    const bytes = asciiBytes(text);
    expect(bytesToBase64(bytes)).toBe(base64);
    expect(base64ToBytes(base64)).toEqual({ ok: true, value: bytes });
  });

  it.each(rfcVectors)('converts the URL-safe form of "%s" without padding', (text, base64) => {
    const bytes = asciiBytes(text);
    const unpadded = base64.replaceAll('=', '');
    expect(bytesToBase64(bytes, 'base64url')).toBe(unpadded);
    expect(base64ToBytes(unpadded, 'base64url')).toEqual({ ok: true, value: bytes });
  });

  it('uses "+/" in the standard and "-_" in the URL-safe alphabet', () => {
    expect(bytesToBase64(bytesOf(0xfb, 0xff))).toBe('+/8=');
    expect(bytesToBase64(bytesOf(0xfb, 0xff), 'base64url')).toBe('-_8');
  });

  it.each(['base64', 'base64url'] as const)('round-trips all byte values as %s', (variant) => {
    // Three rotations, so that every value appears at each position of a 3-byte group.
    for (const shift of [0, 1, 2]) {
      const bytes = Uint8Array.from([...allByteValues.slice(shift), ...allByteValues]);
      expect(base64ToBytes(bytesToBase64(bytes, variant), variant)).toEqual({
        ok: true,
        value: bytes,
      });
    }
  });

  it.each([
    ['missing padding', 'Zg', 'base64'],
    ['padding in the URL-safe form', 'Zg==', 'base64url'],
    ['line breaks and spaces', ' Z\r\ng =\n=\t', 'base64'],
    ['unused bits that are not zero', 'Zh==', 'base64'],
  ] as const)('accepts %s', (_, text, variant) => {
    expect(base64ToBytes(text, variant)).toEqual({ ok: true, value: bytesOf(0x66) });
  });

  it.each([
    ['Zm9v!', 'base64', 'invalidCharacter'],
    ['Zm9č', 'base64', 'invalidCharacter'],
    ['-_8=', 'base64', 'invalidCharacter'],
    ['+/8=', 'base64url', 'invalidCharacter'],
    ['Z', 'base64', 'invalidLength'],
    ['Zm9vY', 'base64', 'invalidLength'],
    ['Z===', 'base64', 'invalidLength'],
    ['Zg=', 'base64', 'invalidPadding'],
    ['Zg===', 'base64', 'invalidPadding'],
    ['Zm8==', 'base64', 'invalidPadding'],
    ['Zm9v=', 'base64', 'invalidPadding'],
    ['Zm9v====', 'base64', 'invalidPadding'],
    ['=', 'base64', 'invalidPadding'],
    ['Zg==Zg==', 'base64', 'invalidPadding'],
    ['Zg=', 'base64url', 'invalidPadding'],
  ] as const)('rejects "%s" as %s with %s', (text, variant, error) => {
    expect(base64ToBytes(text, variant)).toEqual({ ok: false, error });
  });
});

describe('hex', () => {
  it.each(rfcVectors)('converts the RFC 4648 vector "%s"', (text, _, base16) => {
    const bytes = asciiBytes(text);
    expect(bytesToHex(bytes)).toBe(base16.toLowerCase());
    expect(hexToBytes(base16)).toEqual({ ok: true, value: bytes });
  });

  it('round-trips all byte values', () => {
    expect(hexToBytes(bytesToHex(allByteValues))).toEqual({ ok: true, value: allByteValues });
  });

  it('ignores whitespace and case', () => {
    expect(hexToBytes(' DE ad\nBe eF ')).toEqual({
      ok: true,
      value: bytesOf(0xde, 0xad, 0xbe, 0xef),
    });
  });

  it.each([
    ['0x66', 'invalidCharacter'],
    ['de:ad', 'invalidCharacter'],
    ['6g', 'invalidCharacter'],
    ['666', 'invalidLength'],
  ])('rejects "%s" with %s', (text, error) => {
    expect(hexToBytes(text)).toEqual({ ok: false, error });
  });
});
