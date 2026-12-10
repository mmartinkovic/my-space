import { describe, expect, it } from 'vitest';
import { generateVapidKeys, isVapidKeyPair, isVapidPrivateKey, isVapidPublicKey } from './vapid.ts';

const ecdsa = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const p256OrderHex = 'ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551';

/** WebCrypto imports the private scalar only as a JWK with the public point next to it. */
const importKeyPair = async ({
  publicKey,
  privateKey,
}: {
  readonly publicKey: string;
  readonly privateKey: string;
}) => {
  const point = Buffer.from(publicKey, 'base64url');
  const x = point.subarray(1, 33).toString('base64url');
  const y = point.subarray(33, 65).toString('base64url');
  return {
    publicKey: await crypto.subtle.importKey('raw', point, ecdsa, false, ['verify']),
    privateKey: await crypto.subtle.importKey(
      'jwk',
      { kty: 'EC', crv: 'P-256', x, y, d: privateKey },
      ecdsa,
      false,
      ['sign'],
    ),
  };
};

describe('generateVapidKeys', () => {
  it('returns an uncompressed P-256 public key and a 32-byte private key in base64url', async () => {
    const { publicKey, privateKey } = await generateVapidKeys();

    expect(publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    expect(privateKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(publicKey, 'base64url')).toHaveLength(65);
    expect(Buffer.from(publicKey, 'base64url')[0]).toBe(0x04);
    expect(Buffer.from(privateKey, 'base64url')).toHaveLength(32);
    expect(isVapidPublicKey(publicKey)).toBe(true);
    expect(isVapidPrivateKey(privateKey)).toBe(true);
  });

  it('returns a pair whose private key signs what the public key verifies', async () => {
    const keys = await generateVapidKeys();
    const { publicKey, privateKey } = await importKeyPair(keys);
    const data = new TextEncoder().encode('vapid');
    const algorithm = { name: 'ECDSA', hash: 'SHA-256' } as const;

    const signature = await crypto.subtle.sign(algorithm, privateKey, data);

    await expect(crypto.subtle.verify(algorithm, publicKey, signature, data)).resolves.toBe(true);
    expect(isVapidKeyPair(keys)).toBe(true);
  });

  it('returns a new pair on every call', async () => {
    const [first, second] = await Promise.all([generateVapidKeys(), generateVapidKeys()]);

    expect(first.publicKey).not.toBe(second.publicKey);
    expect(first.privateKey).not.toBe(second.privateKey);
  });
});

describe('isVapidPublicKey', () => {
  const valid = Buffer.concat([Buffer.from([0x04]), Buffer.alloc(64, 7)]).toString('base64url');

  it.each([
    ['65 bytes starting with 0x04', valid, true],
    ['compressed point prefix', Buffer.alloc(65, 2).toString('base64url'), false],
    ['64 bytes', valid.slice(0, 86), false],
    ['padded', `${valid}=`, false],
    ['standard base64 alphabet', valid.replace(/^.{2}/, '+/'), false],
    ['non-zero trailing bits', `${valid.slice(0, 86)}B`, false],
    ['empty', '', false],
  ])('%s → %s', (_case, text, expected) => {
    expect(isVapidPublicKey(text)).toBe(expected);
  });
});

describe('isVapidPrivateKey', () => {
  const valid = Buffer.alloc(32, 9).toString('base64url');

  it.each([
    ['32 bytes', valid, true],
    ['31 bytes', Buffer.alloc(31, 9).toString('base64url'), false],
    ['33 bytes', Buffer.alloc(33, 9).toString('base64url'), false],
    ['padded', `${valid}=`, false],
    ['space inside', `${valid.slice(0, 20)} ${valid.slice(21)}`, false],
  ])('%s → %s', (_case, text, expected) => {
    expect(isVapidPrivateKey(text)).toBe(expected);
  });
});

describe('isVapidKeyPair', () => {
  it('rejects a private key from another pair', async () => {
    const [first, second] = await Promise.all([generateVapidKeys(), generateVapidKeys()]);

    expect(isVapidKeyPair({ publicKey: first.publicKey, privateKey: second.privateKey })).toBe(
      false,
    );
  });

  it.each([
    ['zero', Buffer.alloc(32).toString('base64url')],
    ['the group order', Buffer.from(p256OrderHex, 'hex').toString('base64url')],
    ['above the group order', Buffer.alloc(32, 0xff).toString('base64url')],
  ])('rejects a private scalar equal to %s', async (_case, privateKey) => {
    const { publicKey } = await generateVapidKeys();

    expect(isVapidKeyPair({ publicKey, privateKey })).toBe(false);
  });
});
