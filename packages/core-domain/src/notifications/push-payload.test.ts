import { describe, expect, it } from 'vitest';
import { buildPushPayload, pushPayloadMaxBytes, pushTtlSeconds } from './push-payload.ts';
import type { PushContent } from './push-payload.ts';

const content = (overrides: Partial<PushContent> = {}): PushContent => ({
  title: 'Liverpool – Arsenal',
  body: 'Výkop o 60 minút',
  navigate: 'https://app.example.test/calendar',
  lang: 'sk',
  ...overrides,
});

/** UTF-8 size by percent-encoding, independent of the implementation's own count. */
const utf8Bytes = (text: string) => encodeURIComponent(text).replace(/%[0-9A-F]{2}/g, 'x').length;

describe('buildPushPayload', () => {
  it('builds a declarative message the service worker can show too', () => {
    expect(JSON.parse(buildPushPayload(content({ appBadge: 2 })))).toStrictEqual({
      web_push: 8030,
      notification: {
        title: 'Liverpool – Arsenal',
        body: 'Výkop o 60 minút',
        lang: 'sk',
        navigate: 'https://app.example.test/calendar',
        data: { navigate: 'https://app.example.test/calendar' },
      },
      app_badge: 2,
    });
  });

  it('leaves the app badge out unless it is given, and keeps 0', () => {
    expect(JSON.parse(buildPushPayload(content()))).not.toHaveProperty('app_badge');
    expect(JSON.parse(buildPushPayload(content({ appBadge: 0 })))).toHaveProperty('app_badge', 0);
  });

  it.each([
    ['ASCII', 'a', 1],
    ['two-byte letters', 'ž', 2],
    ['three-byte characters', '€', 3],
    ['emoji', '🏁', 4],
    ['quotes (escaped in JSON)', '"', 2],
    ['control characters (escaped in JSON)', '\u0001', 6],
  ])('cuts a long body of %s just below 2 KB', (_case, character, jsonBytesEach) => {
    const payload = buildPushPayload(content({ body: character.repeat(3_000) }));

    const size = utf8Bytes(payload);
    expect(size).toBeLessThanOrEqual(pushPayloadMaxBytes);
    expect(size).toBeGreaterThan(pushPayloadMaxBytes - jsonBytesEach);
    expect(JSON.parse(payload)).toHaveProperty(
      'notification.body',
      expect.stringMatching(new RegExp(`^(?:${character})+…$`, 'u')),
    );
  });

  it('keeps a body that fits exactly and cuts one that is a byte longer', () => {
    const room = pushPayloadMaxBytes - utf8Bytes(buildPushPayload(content({ body: '' })));

    const exact = buildPushPayload(content({ body: 'a'.repeat(room) }));
    expect(utf8Bytes(exact)).toBe(pushPayloadMaxBytes);
    expect(JSON.parse(exact)).toHaveProperty('notification.body', 'a'.repeat(room));

    const longer = buildPushPayload(content({ body: 'a'.repeat(room + 1) }));
    expect(JSON.parse(longer)).toHaveProperty('notification.body', `${'a'.repeat(room - 3)}…`);
  });

  it('cuts a title to 100 characters without splitting an emoji', () => {
    const payload = buildPushPayload(content({ title: '🏁'.repeat(101) }));

    expect(JSON.parse(payload)).toHaveProperty('notification.title', `${'🏁'.repeat(99)}…`);
  });

  it.each<[string, Partial<PushContent>]>([
    ['an empty title', { title: '' }],
    ['a blank title', { title: '  ' }],
    ['a relative URL', { navigate: '/calendar' }],
    ['a URL of another scheme', { navigate: 'javascript:alert(1)' }],
    ['a URL with a space', { navigate: 'https://app.example.test/a b' }],
    ['a URL that leaves no room', { navigate: `https://app.example.test/${'a'.repeat(1_000)}` }],
    ['a negative badge', { appBadge: -1 }],
    ['a fractional badge', { appBadge: 1.5 }],
  ])('rejects %s', (_case, overrides) => {
    expect(() => buildPushPayload(content({ body: 'text', ...overrides }))).toThrow(RangeError);
  });
});

describe('pushTtlSeconds', () => {
  const now = new Date('2026-12-13T12:00:00.000Z');

  it.each([
    ['no expiry → 12 hours', null, 43_200],
    ['an hour ahead', '2026-12-13T13:00:00.000Z', 3_600],
    ['a part of a second is dropped', '2026-12-13T12:00:10.900Z', 10],
    ['less than a second ahead → 1', '2026-12-13T12:00:00.500Z', 1],
    ['already expired → 1', '2026-12-13T11:00:00.000Z', 1],
    ['two months ahead → 28 days', '2027-02-13T12:00:00.000Z', 2_419_200],
  ])('%s', (_case, expiresAt, expected) => {
    expect(
      pushTtlSeconds({ now, expiresAt: expiresAt === null ? null : new Date(expiresAt) }),
    ).toBe(expected);
  });

  it('throws for an invalid date', () => {
    expect(() => pushTtlSeconds({ now, expiresAt: new Date(Number.NaN) })).toThrow(RangeError);
  });
});
