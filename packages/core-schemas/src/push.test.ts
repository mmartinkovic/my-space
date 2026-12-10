import { describe, expect, it } from 'vitest';
import {
  pushEndpointHost,
  pushSubscribeRequestSchema,
  pushSubscriptionInfoSchema,
  pushSubscriptionRenameRequestSchema,
  vapidPublicKeyResponseSchema,
} from './push.ts';

/** Example keys from web.dev "Subscribing a user", as a browser reports them (padded). */
const paddedP256dh =
  'BIPUL12DLfytvTajnryr2PRdAgXS3HGKiLqndGcJGabyhHheJYlNGCeXl1dn18gSJ1WAkAPIxr4gK0_dQds4yiI=';
const paddedAuth = 'FPssNDTKnInHVndSTdbKFw==';
const p256dh = paddedP256dh.slice(0, -1);
const auth = paddedAuth.slice(0, -2);

const subscribeRequest = (
  overrides: { endpoint?: string; p256dh?: string; auth?: string; label?: string } = {},
) => ({
  endpoint: overrides.endpoint ?? 'https://web.push.apple.com/QGuQyavXutnMH8jYfMpM',
  keys: { p256dh: overrides.p256dh ?? p256dh, auth: overrides.auth ?? auth },
  label: overrides.label ?? 'iPhone',
});

describe('pushEndpointHost', () => {
  it.each([
    ['https://web.push.apple.com/QGuQyavXutnMH8jYfMpM', 'web.push.apple.com'],
    ['https://api.push.apple.com/3/device/abc', 'api.push.apple.com'],
    ['https://fcm.googleapis.com/fcm/send/dAbC:APA91bE-x_y', 'fcm.googleapis.com'],
    [
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABk',
      'updates.push.services.mozilla.com',
    ],
    [
      'https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB%2b',
      'wns2-par02p.notify.windows.com',
    ],
  ])('accepts %s', (endpoint, host) => {
    expect(pushEndpointHost(endpoint)).toBe(host);
  });

  it.each([
    ['plain http', 'http://web.push.apple.com/abc'],
    ['an unknown host', 'https://push.example.com/abc'],
    ['a look-alike suffix', 'https://web.push.apple.com.evil.test/abc'],
    ['a host merely ending in the suffix text', 'https://evilpush.apple.com/abc'],
    ['the bare wildcard domain', 'https://push.apple.com/abc'],
    ['a subdomain of an exact host', 'https://x.fcm.googleapis.com/abc'],
    ['an explicit port', 'https://fcm.googleapis.com:8443/fcm/send/abc'],
    ['user info before the host', 'https://fcm.googleapis.com@evil.test/abc'],
    ['user info hiding the host', 'https://evil.test#@fcm.googleapis.com/abc'],
    ['an uppercase host', 'https://FCM.googleapis.com/fcm/send/abc'],
    ['a trailing dot', 'https://fcm.googleapis.com./fcm/send/abc'],
    ['no path', 'https://fcm.googleapis.com'],
    ['whitespace in the path', 'https://fcm.googleapis.com/fcm send'],
    ['an IP literal', 'https://127.0.0.1/abc'],
    ['an endpoint over 2048 characters', `https://fcm.googleapis.com/${'a'.repeat(2030)}`],
  ])('rejects %s', (_case, endpoint) => {
    expect(pushEndpointHost(endpoint)).toBeUndefined();
  });
});

describe('pushSubscribeRequestSchema', () => {
  it('accepts unpadded keys as they are', () => {
    expect(pushSubscribeRequestSchema.parse(subscribeRequest())).toEqual(subscribeRequest());
  });

  it('strips the padding some browsers add to the keys', () => {
    const parsed = pushSubscribeRequestSchema.parse(
      subscribeRequest({ p256dh: paddedP256dh, auth: paddedAuth }),
    );
    expect(parsed.keys).toEqual({ p256dh, auth });
  });

  it('trims the label and ignores members it does not know', () => {
    const parsed = pushSubscribeRequestSchema.parse({
      ...subscribeRequest({ label: '  Laptop  ' }),
      expirationTime: null,
    });
    expect(parsed).toEqual(subscribeRequest({ label: 'Laptop' }));
  });

  it.each<[string, Parameters<typeof subscribeRequest>[0]]>([
    ['an endpoint of an unknown host', { endpoint: 'https://push.example.com/abc' }],
    ['a p256dh key one byte short', { p256dh: p256dh.slice(0, -2) }],
    ['a p256dh key one character long', { p256dh: `${p256dh}A` }],
    ['a p256dh key whose first character rules out 0x04', { p256dh: `A${p256dh.slice(1)}` }],
    ['a p256dh key whose second character rules out 0x04', { p256dh: `BQ${p256dh.slice(2)}` }],
    ['a standard-base64 p256dh key', { p256dh: `${p256dh.slice(0, -1)}+` }],
    ['an auth secret one character short', { auth: auth.slice(0, -1) }],
    ['an auth secret 17 bytes long', { auth: `${auth}AA` }],
    ['an auth secret with a foreign character', { auth: `${auth.slice(0, -1)}/` }],
    ['an empty label', { label: '   ' }],
    ['a label over 64 characters', { label: 'x'.repeat(65) }],
  ])('rejects %s', (_case, overrides) => {
    expect(pushSubscribeRequestSchema.safeParse(subscribeRequest(overrides)).success).toBe(false);
  });
});

describe('pushSubscriptionRenameRequestSchema', () => {
  it.each([
    ['iPad', 'iPad'],
    ['  Desktop  ', 'Desktop'],
    ['x'.repeat(64), 'x'.repeat(64)],
  ])('accepts %j as %j', (label, expected) => {
    expect(pushSubscriptionRenameRequestSchema.parse({ label })).toEqual({ label: expected });
  });

  it.each(['', '  ', 'x'.repeat(65)])('rejects %j', (label) => {
    expect(pushSubscriptionRenameRequestSchema.safeParse({ label }).success).toBe(false);
  });
});

describe('pushSubscriptionInfoSchema', () => {
  const subscription = {
    id: '6f1b6c1e-2a43-4d1b-9a55-3a0e7d1f4c21',
    label: 'iPhone',
    endpointHost: 'web.push.apple.com',
    userAgent: null,
    createdAt: '2026-12-10T08:00:00.000Z',
    lastSuccessAt: null,
    consecutiveFailures: 0,
  };

  it('accepts a subscription that has not been delivered to yet', () => {
    expect(pushSubscriptionInfoSchema.parse(subscription)).toEqual(subscription);
  });

  it('never carries the full endpoint', () => {
    const parsed = pushSubscriptionInfoSchema.parse({
      ...subscription,
      endpoint: 'https://web.push.apple.com/QGuQyavXutnMH8jYfMpM',
    });
    expect(parsed).not.toHaveProperty('endpoint');
  });

  it('rejects a negative failure count', () => {
    expect(
      pushSubscriptionInfoSchema.safeParse({ ...subscription, consecutiveFailures: -1 }).success,
    ).toBe(false);
  });
});

describe('vapidPublicKeyResponseSchema', () => {
  it('accepts an unpadded uncompressed P-256 point', () => {
    expect(vapidPublicKeyResponseSchema.safeParse({ publicKey: p256dh }).success).toBe(true);
  });

  it.each([paddedP256dh, p256dh.slice(1), ''])('rejects %j', (publicKey) => {
    expect(vapidPublicKeyResponseSchema.safeParse({ publicKey }).success).toBe(false);
  });
});
