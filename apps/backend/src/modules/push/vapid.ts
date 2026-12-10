import { createECDH } from 'node:crypto';

/**
 * VAPID application server keys (RFC 8292) in the form the `web-push` library expects: the
 * public key is the uncompressed P-256 point (`0x04 || x || y`, 65 bytes), the private key is
 * the scalar `d` (32 bytes), both unpadded base64url.
 */
export type VapidKeys = { readonly publicKey: string; readonly privateKey: string };

const publicKeyBytes = 65;
const privateKeyBytes = 32;
const uncompressedPointPrefix = 0x04;
/** Order n of the P-256 base point (SEC 2, secp256r1); a private key is in [1, n-1]. */
const p256Order = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/**
 * Bytes of an unpadded base64url string, or `undefined` when it is not in canonical form
 * (Node's decoder silently skips foreign characters and ignores trailing bits).
 */
const decodeBase64Url = (text: string): Buffer | undefined => {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) {
    return undefined;
  }
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : undefined;
};

export const isVapidPublicKey = (text: string): boolean => {
  const bytes = decodeBase64Url(text);
  return bytes?.length === publicKeyBytes && bytes[0] === uncompressedPointPrefix;
};

export const isVapidPrivateKey = (text: string): boolean =>
  decodeBase64Url(text)?.length === privateKeyBytes;

/** True when the private key is a valid P-256 scalar whose public point is `publicKey`. */
export const isVapidKeyPair = ({ publicKey, privateKey }: VapidKeys): boolean => {
  const publicBytes = decodeBase64Url(publicKey);
  const privateBytes = decodeBase64Url(privateKey);
  if (publicBytes === undefined || privateBytes?.length !== privateKeyBytes) {
    return false;
  }
  // `setPrivateKey` throws for a scalar outside [1, n-1]; checking first keeps this a plain answer.
  const scalar = BigInt(`0x${privateBytes.toString('hex')}`);
  if (scalar === 0n || scalar >= p256Order) {
    return false;
  }
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(privateBytes);
  return ecdh.getPublicKey().equals(publicBytes);
};

const requireJwkMember = (value: string | undefined, member: string): string => {
  if (value === undefined) {
    throw new Error(`exported VAPID private key has no JWK member "${member}"`);
  }
  return value;
};

/** New random key pair from WebCrypto (ECDSA P-256), for `vapid:generate`. */
export const generateVapidKeys = async (): Promise<VapidKeys> => {
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const rawPublicKey = await crypto.subtle.exportKey('raw', keyPair.publicKey);
  const jwkPrivateKey = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  return {
    publicKey: Buffer.from(rawPublicKey).toString('base64url'),
    privateKey: requireJwkMember(jwkPrivateKey.d, 'd'),
  };
};
