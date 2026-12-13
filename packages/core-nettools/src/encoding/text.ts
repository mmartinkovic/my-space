import { base64ToBytes, bytesToBase64, bytesToHex, hexToBytes } from './bytes.ts';
import { fail, ok } from './result.ts';
import type { EncodingResult } from './result.ts';
import { decodeUtf8, encodeUtf8 } from './utf8.ts';

export const textEncodings = ['base64', 'base64url', 'hex', 'url'] as const;

export type TextEncoding = (typeof textEncodings)[number];

type TextCodec = {
  encode: (text: string) => EncodingResult<string>;
  decode: (encoded: string) => EncodingResult<string>;
};

const percentSign = 0x25;

const createBytesCodec = (
  format: (bytes: Uint8Array) => string,
  parse: (encoded: string) => EncodingResult<Uint8Array>,
): TextCodec => ({
  encode: (text) => {
    const bytes = encodeUtf8(text);
    return bytes.ok ? ok(format(bytes.value)) : bytes;
  },
  decode: (encoded) => {
    const bytes = parse(encoded);
    return bytes.ok ? decodeUtf8(bytes.value) : bytes;
  },
});

/** Bytes behind a percent-encoded text; characters that are not escaped stand for themselves. */
const percentEncodedToBytes = (encoded: string): EncodingResult<Uint8Array> => {
  if (/%(?![\da-f]{2})/i.test(encoded)) {
    return fail('malformedPercent');
  }
  const source = encodeUtf8(encoded);
  if (!source.ok) {
    return source;
  }
  const bytes: number[] = [];
  let position = 0;
  while (position < source.value.length) {
    const byte = source.value[position] ?? 0;
    const isEscape = byte === percentSign;
    const hexDigits = source.value.subarray(position + 1, position + 3);
    bytes.push(isEscape ? Number.parseInt(String.fromCharCode(...hexDigits), 16) : byte);
    position += isEscape ? 3 : 1;
  }
  return ok(Uint8Array.from(bytes));
};

const urlCodec: TextCodec = {
  // `encodeURIComponent` throws only for lone surrogates, which are refused first.
  encode: (text) => (text.isWellFormed() ? ok(encodeURIComponent(text)) : fail('loneSurrogate')),
  decode: (encoded) => {
    const bytes = percentEncodedToBytes(encoded);
    return bytes.ok ? decodeUtf8(bytes.value) : bytes;
  },
};

const codecs: Record<TextEncoding, TextCodec> = {
  base64: createBytesCodec(bytesToBase64, base64ToBytes),
  base64url: createBytesCodec(
    (bytes) => bytesToBase64(bytes, 'base64url'),
    (encoded) => base64ToBytes(encoded, 'base64url'),
  ),
  hex: createBytesCodec(bytesToHex, hexToBytes),
  url: urlCodec,
};

/** Encodes the UTF-8 form of a text. The only possible error is `loneSurrogate`. */
export const encodeText = (text: string, encoding: TextEncoding): EncodingResult<string> =>
  codecs[encoding].encode(text);

/**
 * Decodes back to the text. URL percent-encoding works on a URL component: `+` stays a plus
 * sign, it does not mean a space as in submitted forms.
 */
export const decodeText = (encoded: string, encoding: TextEncoding): EncodingResult<string> =>
  codecs[encoding].decode(encoded);
