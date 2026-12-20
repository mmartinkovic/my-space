import { bytesToBase64, bytesToHex } from '@projectu/core-nettools';

export const hashAlgorithms = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'] as const;

export type HashAlgorithm = (typeof hashAlgorithms)[number];

export type HashDigest = {
  readonly algorithm: HashAlgorithm;
  readonly hex: string;
  readonly base64: string;
};

export type HashError = 'loneSurrogate' | 'fileFailed';

export type HashResult =
  | { readonly ok: true; readonly digests: readonly HashDigest[] }
  | { readonly ok: false; readonly error: HashError };

/** One algorithm after another: WebCrypto copies its input, and a file may be large. */
const digestBytes = async (bytes: BufferSource): Promise<readonly HashDigest[]> => {
  const digests: HashDigest[] = [];
  for (const algorithm of hashAlgorithms) {
    const digest = new Uint8Array(await crypto.subtle.digest(algorithm, bytes));
    digests.push({ algorithm, hex: bytesToHex(digest), base64: bytesToBase64(digest) });
  }
  return digests;
};

/** Hashes the UTF-8 form of a text. `TextEncoder` would silently replace a lone surrogate. */
export const hashText = async (text: string): Promise<HashResult> =>
  text.isWellFormed()
    ? { ok: true, digests: await digestBytes(new TextEncoder().encode(text)) }
    : { ok: false, error: 'loneSurrogate' };

/** Hashes a local file in the browser; nothing is uploaded. */
export const hashFile = async (file: Blob): Promise<HashResult> => {
  try {
    return { ok: true, digests: await digestBytes(await file.arrayBuffer()) };
  } catch {
    // The file was moved, changed or locked since it was chosen, or does not fit into memory; the
    // browser does not tell these apart reliably, so the page names them all.
    return { ok: false, error: 'fileFailed' };
  }
};
