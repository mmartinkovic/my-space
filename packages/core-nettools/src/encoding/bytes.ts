import { fail, ok } from './result.ts';
import type { EncodingResult } from './result.ts';

/** Standard alphabet with padding (RFC 4648 §4) or the URL-safe one without it (§5). */
export type Base64Variant = 'base64' | 'base64url';

type Base64Rules = { alphabet: string; foreignCharacter: RegExp; isPadded: boolean };

const alphanumerics = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const base64Rules: Record<Base64Variant, Base64Rules> = {
  base64: {
    alphabet: `${alphanumerics}+/`,
    foreignCharacter: /[^A-Za-z\d+/=]/,
    isPadded: true,
  },
  base64url: {
    alphabet: `${alphanumerics}-_`,
    foreignCharacter: /[^A-Za-z\d\-_=]/,
    isPadded: false,
  },
};

const removeWhitespace = (text: string): string => text.replace(/\s+/g, '');

export const bytesToBase64 = (bytes: Uint8Array, variant: Base64Variant = 'base64'): string => {
  const { alphabet, isPadded } = base64Rules[variant];
  let text = '';
  for (let start = 0; start < bytes.length; start += 3) {
    const [first = 0, second, third] = bytes.subarray(start, start + 3);
    const group = (first << 16) | ((second ?? 0) << 8) | (third ?? 0);
    const padding = isPadded ? '=' : '';
    text += alphabet.charAt(group >> 18);
    text += alphabet.charAt((group >> 12) & 0x3f);
    text += second === undefined ? padding : alphabet.charAt((group >> 6) & 0x3f);
    text += third === undefined ? padding : alphabet.charAt(group & 0x3f);
  }
  return text;
};

/**
 * Decodes Base64. Whitespace is ignored and the padding may be left out, but padding that is
 * there has to be complete. Unused bits of the last character are ignored.
 */
export const base64ToBytes = (
  text: string,
  variant: Base64Variant = 'base64',
): EncodingResult<Uint8Array<ArrayBuffer>> => {
  const { alphabet, foreignCharacter } = base64Rules[variant];
  const compact = removeWhitespace(text);
  if (foreignCharacter.test(compact)) {
    return fail('invalidCharacter');
  }
  const paddingStart = compact.indexOf('=');
  const digits = paddingStart === -1 ? compact : compact.slice(0, paddingStart);
  const padding = compact.slice(digits.length);
  const lastGroupLength = digits.length % 4;
  if (lastGroupLength === 1) {
    return fail('invalidLength');
  }
  if (padding !== '' && (lastGroupLength === 0 || padding !== '='.repeat(4 - lastGroupLength))) {
    return fail('invalidPadding');
  }
  const bytes = new Uint8Array(Math.floor((digits.length * 3) / 4));
  let length = 0;
  let pending = 0;
  let pendingBits = 0;
  for (const digit of digits) {
    // At most 6 bits are left over from the previous digits, so 12 bits are enough.
    pending = ((pending << 6) | alphabet.indexOf(digit)) & 0xf_ff;
    pendingBits += 6;
    if (pendingBits >= 8) {
      pendingBits -= 8;
      bytes[length] = (pending >> pendingBits) & 0xff;
      length += 1;
    }
  }
  return ok(bytes);
};

/** Two lower-case hex digits per byte. */
export const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Decodes hex digits in either case; whitespace is ignored. */
export const hexToBytes = (text: string): EncodingResult<Uint8Array<ArrayBuffer>> => {
  const digits = removeWhitespace(text);
  if (/[^\da-f]/i.test(digits)) {
    return fail('invalidCharacter');
  }
  if (digits.length % 2 !== 0) {
    return fail('invalidLength');
  }
  return ok(
    Uint8Array.from({ length: digits.length / 2 }, (_, index) =>
      Number.parseInt(digits.slice(index * 2, index * 2 + 2), 16),
    ),
  );
};
