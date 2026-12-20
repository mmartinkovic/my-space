import { describe, expect, it } from 'vitest';
import { telegramStatusResponseSchema } from './telegram.ts';

describe('telegramStatusResponseSchema', () => {
  it.each([
    { status: 'not-configured' },
    { status: 'unreachable' },
    { status: 'registered', pendingUpdateCount: 0, lastDeliveryError: null },
    {
      status: 'registered',
      pendingUpdateCount: 2,
      lastDeliveryError: { at: '2026-12-20T12:00:00.000Z', message: 'Connection refused' },
    },
    { status: 'other-url', pendingUpdateCount: 1 },
    { status: 'not-registered', pendingUpdateCount: 0 },
  ])('accepts $status', (response) => {
    expect(telegramStatusResponseSchema.parse(response)).toStrictEqual(response);
  });

  it('drops the address and the error of a webhook that belongs to another app', () => {
    expect(
      telegramStatusResponseSchema.parse({
        status: 'other-url',
        pendingUpdateCount: 1,
        url: 'https://other.example.test/hook',
        lastDeliveryError: { at: '2026-12-20T12:00:00.000Z', message: 'Connection refused' },
      }),
    ).toStrictEqual({ status: 'other-url', pendingUpdateCount: 1 });
  });

  it.each([
    ['an unknown status', { status: 'ok' }],
    ['a negative count', { status: 'not-registered', pendingUpdateCount: -1 }],
    [
      'a registered webhook without its last error',
      { status: 'registered', pendingUpdateCount: 0 },
    ],
  ])('rejects %s', (_case, response) => {
    expect(telegramStatusResponseSchema.safeParse(response).success).toBe(false);
  });
});
