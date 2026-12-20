import { describe, expect, it } from 'vitest';
import { hashFile, hashText } from './compute-hashes.ts';

/** The empty input and `abc` are the FIPS 180 examples; the last one was checked with OpenSSL. */
const vectors = [
  {
    text: '',
    digests: [
      {
        algorithm: 'SHA-1',
        hex: 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
        base64: '2jmj7l5rSw0yVb/vlWAYkK/YBwk=',
      },
      {
        algorithm: 'SHA-256',
        hex: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        base64: '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=',
      },
      {
        algorithm: 'SHA-384',
        hex: '38b060a751ac96384cd9327eb1b1e36a21fdb71114be07434c0cc7bf63f6e1da274edebfe76f65fbd51ad2f14898b95b',
        base64: 'OLBgp1GsljhM2TJ+sbHjaiH9txEUvgdDTAzHv2P24donTt6/529l+9Ua0vFImLlb',
      },
      {
        algorithm: 'SHA-512',
        hex: 'cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e',
        base64:
          'z4PhNX7vuL3xVChQ1m2AB9Yg5AULVxXcg/SpIdNs6c5H0NE8XYXysP+DGNKHfuwvY7kxvUdBeoGlODJ6+SfaPg==',
      },
    ],
  },
  {
    text: 'abc',
    digests: [
      {
        algorithm: 'SHA-1',
        hex: 'a9993e364706816aba3e25717850c26c9cd0d89d',
        base64: 'qZk+NkcGgWq6PiVxeFDCbJzQ2J0=',
      },
      {
        algorithm: 'SHA-256',
        hex: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        base64: 'ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=',
      },
      {
        algorithm: 'SHA-384',
        hex: 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
        base64: 'ywB1P0WjXou1oD1pmsZQBycsMqsO3tFjGotgWkP/W+2AhgcroefMI1i67KE0yCWn',
      },
      {
        algorithm: 'SHA-512',
        hex: 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
        base64:
          '3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==',
      },
    ],
  },
  {
    text: 'Žltý kôň',
    digests: [
      {
        algorithm: 'SHA-1',
        hex: 'bcb52806980d1d6c253babae1bbdd6c167da44c4',
        base64: 'vLUoBpgNHWwlO6uuG73WwWfaRMQ=',
      },
      {
        algorithm: 'SHA-256',
        hex: '637344c2ca74ab6004cb3dc3398c7efbb676219370648590126cd967ecc7a1d5',
        base64: 'Y3NEwsp0q2AEyz3DOYx++7Z2IZNwZIWQEmzZZ+zHodU=',
      },
      {
        algorithm: 'SHA-384',
        hex: 'd7bad27668bf01e63b8a1462d3cc2cb0bc2e237304080ddbc68d9960d92ca3f8ff601c7519ecbe59ee80fdbb0e5e8981',
        base64: '17rSdmi/AeY7ihRi08wssLwuI3MECA3bxo2ZYNkso/j/YBx1Gey+We6A/bsOXomB',
      },
      {
        algorithm: 'SHA-512',
        hex: '0df0e045fa26cb73a64ffc05129c9a435781b259843d35c6485baf18857c5b685c6972aa719017c7b90fbdbc26b44decc134d493ab9452ab8730ba1b34ad76d4',
        base64:
          'DfDgRfomy3OmT/wFEpyaQ1eBslmEPTXGSFuvGIV8W2hcaXKqcZAXx7kPvbwmtE3swTTUk6uUUquHMLobNK121A==',
      },
    ],
  },
];

describe('known SHA vectors', () => {
  it.each(vectors)('hashes the text "$text"', async ({ text, digests }) => {
    expect(await hashText(text)).toEqual({ ok: true, digests });
  });

  it.each(vectors)('hashes a file with the content "$text"', async ({ text, digests }) => {
    expect(await hashFile(new Blob([text]))).toEqual({ ok: true, digests });
  });
});

describe('failures', () => {
  it('refuses a lone surrogate instead of hashing a replacement character', async () => {
    expect(await hashText('ok\uD800')).toEqual({ ok: false, error: 'loneSurrogate' });
  });

  it('reports a file that cannot be read', async () => {
    const file = new Blob(['abc']);
    file.arrayBuffer = () => Promise.reject(new DOMException('moved', 'NotReadableError'));

    expect(await hashFile(file)).toEqual({ ok: false, error: 'fileFailed' });
  });
});
