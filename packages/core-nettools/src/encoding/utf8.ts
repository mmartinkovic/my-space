import { fail, ok } from './result.ts';
import type { EncodingResult } from './result.ts';

const continuationByte = (bits: number): number => 0x80 | (bits & 0x3f);

const encodeCodePoint = (codePoint: number): number[] => {
  if (codePoint < 0x80) {
    return [codePoint];
  }
  if (codePoint < 0x8_00) {
    return [0xc0 | (codePoint >> 6), continuationByte(codePoint)];
  }
  if (codePoint < 0x1_00_00) {
    return [
      0xe0 | (codePoint >> 12),
      continuationByte(codePoint >> 6),
      continuationByte(codePoint),
    ];
  }
  return [
    0xf0 | (codePoint >> 18),
    continuationByte(codePoint >> 12),
    continuationByte(codePoint >> 6),
    continuationByte(codePoint),
  ];
};

/** UTF-8 bytes of a text; `core-*` has no `TextEncoder`, which would also hide lone surrogates. */
export const encodeUtf8 = (text: string): EncodingResult<Uint8Array<ArrayBuffer>> => {
  if (!text.isWellFormed()) {
    return fail('loneSurrogate');
  }
  const bytes: number[] = [];
  for (const character of text) {
    bytes.push(...encodeCodePoint(character.codePointAt(0) ?? 0));
  }
  return ok(Uint8Array.from(bytes));
};

/**
 * `length` of the sequence a lead byte starts, the code point bits it carries, and the lowest
 * code point that needs this length (a lower one is an overlong form).
 */
type Utf8Lead = { length: number; bits: number; minimum: number };

const parseLeadByte = (byte: number): Utf8Lead | null => {
  if (byte < 0x80) {
    return { length: 1, bits: byte, minimum: 0 };
  }
  if (byte >> 5 === 0b110) {
    return { length: 2, bits: byte & 0x1f, minimum: 0x80 };
  }
  if (byte >> 4 === 0b1110) {
    return { length: 3, bits: byte & 0x0f, minimum: 0x8_00 };
  }
  if (byte >> 3 === 0b1_1110) {
    return { length: 4, bits: byte & 0x07, minimum: 0x1_00_00 };
  }
  return null;
};

const isSurrogate = (codePoint: number): boolean => codePoint >= 0xd8_00 && codePoint <= 0xdf_ff;

/** Strict UTF-8 decoding (RFC 3629); a leading byte order mark stays in the text. */
export const decodeUtf8 = (bytes: Uint8Array): EncodingResult<string> => {
  let text = '';
  let position = 0;
  while (position < bytes.length) {
    const lead = parseLeadByte(bytes[position] ?? 0);
    if (lead === null) {
      return fail('invalidUtf8');
    }
    const continuation = bytes.subarray(position + 1, position + lead.length);
    const isComplete =
      continuation.length === lead.length - 1 && continuation.every((byte) => byte >> 6 === 0b10);
    const codePoint = continuation.reduce((bits, byte) => (bits << 6) | (byte & 0x3f), lead.bits);
    if (
      !isComplete ||
      codePoint < lead.minimum ||
      codePoint > 0x10_ff_ff ||
      isSurrogate(codePoint)
    ) {
      return fail('invalidUtf8');
    }
    text += String.fromCodePoint(codePoint);
    position += lead.length;
  }
  return ok(text);
};
