import { describe, expect, it } from 'vitest';
import type { PushDelivery, PushMessage } from '../../push/sender.ts';
import { createPushChannel } from './push.ts';

const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
const expiresAt = new Date('2026-12-13T16:30:00Z');

const delivered: PushDelivery = { subscriptionId: 'phone', status: 'delivered' };
const failed = (error: string): PushDelivery => ({
  subscriptionId: 'desktop',
  status: 'failed',
  error,
  removed: false,
});

const send = async (deliveries: readonly PushDelivery[]) => {
  const messages: PushMessage[] = [];
  const channel = createPushChannel({
    sendPush: ({ message }) => {
      messages.push(message);
      return Promise.resolve(deliveries);
    },
    appOrigin: 'https://app.example.test',
  });
  const result = await channel({
    content: {
      webPush: { title: 'Title', body: 'Body', path: '/calendar', appBadge: 2 },
      telegram: { title: 'Telegram title', body: 'Telegram body' },
    },
    locale: 'sk',
    expiresAt,
    log,
  });
  return { result, messages };
};

describe('createPushChannel', () => {
  it('sends the content with an absolute URL, the language and the expiry', async () => {
    const { messages } = await send([delivered]);

    expect(messages).toEqual([
      {
        title: 'Title',
        body: 'Body',
        appBadge: 2,
        navigate: 'https://app.example.test/calendar',
        lang: 'sk',
        expiresAt,
      },
    ]);
  });

  it.each([
    {
      name: 'every device got it',
      deliveries: [delivered],
      expected: { status: 'sent', providerMessageId: null },
    },
    {
      name: 'only some devices got it',
      deliveries: [failed('HTTP 500'), delivered],
      expected: { status: 'sent', providerMessageId: null },
    },
    {
      name: 'no device got it, with each reason named once',
      deliveries: [failed('HTTP 500'), failed('HTTP 500'), failed('HTTP 403')],
      expected: { status: 'failed', error: 'HTTP 500, HTTP 403' },
    },
    {
      name: 'no device is subscribed',
      deliveries: [],
      expected: { status: 'failed', error: 'No push subscription' },
    },
  ])('reports $expected.status when $name', async ({ deliveries, expected }) => {
    expect((await send(deliveries)).result).toEqual(expected);
  });
});
