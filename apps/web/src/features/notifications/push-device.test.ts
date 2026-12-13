// @vitest-environment jsdom
import { cookieAuth, createApiClient, type FetchRequest } from '@projectu/core-api-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPushDevice } from './push-device.ts';

const subscriptionId = '0b9e7c1e-3f5a-4d8e-9c2b-1a2b3c4d5e6f';
const publicKey = `BA${'A'.repeat(85)}`;
const userAgent =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

const subscriptionJson = {
  endpoint: 'https://web.push.apple.com/abc',
  expirationTime: null,
  keys: { p256dh: publicKey, auth: 'A'.repeat(22) },
};

const subscriptionInfo = {
  id: subscriptionId,
  label: 'iPhone',
  endpointHost: 'web.push.apple.com',
  userAgent,
  createdAt: '2026-12-13T08:00:00.000Z',
  lastSuccessAt: null,
  consecutiveFailures: 0,
};

const namedError = (name: string): Error => Object.assign(new Error(name), { name });

/** An installed iPhone app with a push service and the backend's push routes. */
const setUp = ({
  permission = 'default',
  answer = 'granted',
}: {
  permission?: NotificationPermission;
  answer?: NotificationPermission;
} = {}) => {
  const unsubscribe = vi.fn(() => {
    browser.subscribed = false;
    return Promise.resolve(true);
  });
  const subscription = { unsubscribe, toJSON: () => subscriptionJson };
  const browser = { subscribed: false };
  const server: { subscriptions: (typeof subscriptionInfo)[] } = { subscriptions: [] };

  const subscribe = vi.fn<(options: PushSubscriptionOptionsInit) => Promise<typeof subscription>>(
    () => {
      browser.subscribed = true;
      return Promise.resolve(subscription);
    },
  );
  const registration = {
    pushManager: {
      subscribe,
      getSubscription: () => Promise.resolve(browser.subscribed ? subscription : null),
    },
  };
  const register = vi.fn(() => Promise.resolve(registration));
  vi.stubGlobal('navigator', {
    userAgent,
    maxTouchPoints: 5,
    serviceWorker: {
      register,
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(registration),
    },
  });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('PushManager', vi.fn());
  const notification = {
    permission,
    requestPermission: vi.fn(() => {
      notification.permission = answer;
      return Promise.resolve(answer);
    }),
  };
  vi.stubGlobal('Notification', notification);

  const respond = (url: string, { method }: FetchRequest): unknown => {
    if (url === '/api/push/vapid-public-key') return { publicKey };
    if (url === '/api/push/test') return { delivered: 1, failed: 0, removed: 0 };
    if (method === 'POST') {
      server.subscriptions = [subscriptionInfo];
      return subscriptionInfo;
    }
    return { subscriptions: server.subscriptions };
  };
  const fetch = vi.fn((url: string, request: FetchRequest) =>
    Promise.resolve(new Response(JSON.stringify(respond(url, request)), { status: 200 })),
  );
  const device = createPushDevice({
    api: createApiClient({ baseUrl: '', auth: cookieAuth, fetch }),
  });
  return { device, browser, server, subscribe, unsubscribe, register, fetch };
};

beforeEach(() => {
  localStorage.clear();
});

describe('push device', () => {
  it('is off until it is enabled, then on', async () => {
    const { device, subscribe, register, fetch } = setUp();
    expect(await device.state()).toBe('off');

    await device.enable();

    expect(register).toHaveBeenCalledOnce();
    expect(subscribe).toHaveBeenCalledExactlyOnceWith({
      userVisibleOnly: true,
      applicationServerKey: publicKey,
    });
    const post = fetch.mock.calls.find(([, request]) => request.method === 'POST');
    expect(post?.[0]).toBe('/api/push/subscriptions');
    expect(JSON.parse(post?.[1].body ?? '')).toEqual({
      endpoint: subscriptionJson.endpoint,
      keys: subscriptionJson.keys,
      label: 'iPhone',
    });
    expect(await device.state()).toBe('on');
  });

  it('is off again after the server deleted the subscription', async () => {
    const { device, server } = setUp();
    await device.enable();
    server.subscriptions = [];

    expect(await device.state()).toBe('off');
  });

  it.each([
    { answer: 'denied', state: 'blocked' },
    { answer: 'default', state: 'off' },
  ] as const)('does not subscribe when the answer is $answer', async ({ answer, state }) => {
    const { device, subscribe, fetch } = setUp({ answer });

    await expect(device.enable()).rejects.toThrow('permission was not granted');
    expect(subscribe).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(await device.state()).toBe(state);
  });

  it('replaces a subscription made with an earlier VAPID key', async () => {
    const { device, browser, subscribe, unsubscribe } = setUp({ permission: 'granted' });
    browser.subscribed = true;
    subscribe.mockRejectedValueOnce(namedError('InvalidStateError'));

    await device.enable();

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(subscribe).toHaveBeenCalledTimes(2);
    expect(await device.state()).toBe('on');
  });

  it('reports a push service that refuses the subscription', async () => {
    const { device, subscribe, fetch } = setUp();
    subscribe.mockRejectedValueOnce(namedError('AbortError'));

    await expect(device.enable()).rejects.toThrow('AbortError');
    expect(fetch.mock.calls.every(([, request]) => request.method === 'GET')).toBe(true);
  });

  it('gives up when the service worker does not start', async () => {
    vi.useFakeTimers();
    const { device, subscribe } = setUp();
    vi.stubGlobal('navigator', {
      userAgent,
      serviceWorker: {
        register: () => Promise.resolve(),
        ready: Promise.withResolvers<never>().promise,
      },
    });

    const enabling = expect(device.enable()).rejects.toThrow('did not start in time');
    await vi.runAllTimersAsync();
    await enabling;
    expect(subscribe).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('sends the test notification', async () => {
    const { device } = setUp();

    expect(await device.sendTest()).toEqual({ delivered: 1, failed: 0, removed: 0 });
  });
});
