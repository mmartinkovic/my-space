// @vitest-environment jsdom
import { cookieAuth, createApiClient, type FetchRequest } from '@projectu/core-api-client';
import { formatDate, formatDateTime } from '@projectu/core-i18n';
import {
  pushSubscriptionIdSchema,
  pushSubscriptionRenameRequestSchema,
  type Locale,
  type PushSubscriptionInfo,
} from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPushDevice, createSubscribedDevices } from './push-device.ts';
import { PushSection } from './push-section.tsx';
import { PushSubscriptionsSection } from './push-subscriptions-section.tsx';

const phone: PushSubscriptionInfo = {
  id: pushSubscriptionIdSchema.parse('0b9e7c1e-3f5a-4d8e-9c2b-1a2b3c4d5e6f'),
  label: 'iPhone',
  endpointHost: 'web.push.apple.com',
  userAgent: null,
  createdAt: '2026-12-13T08:00:00.000Z',
  lastSuccessAt: '2026-12-14T06:30:00.000Z',
  consecutiveFailures: 0,
};

const laptop: PushSubscriptionInfo = {
  id: pushSubscriptionIdSchema.parse('5d2f8a90-7b1c-4e3d-8f6a-9b0c1d2e3f40'),
  label: 'Laptop',
  endpointHost: 'fcm.googleapis.com',
  userAgent: null,
  createdAt: '2026-12-14T09:00:00.000Z',
  lastSuccessAt: null,
  consecutiveFailures: 3,
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const apiError = (status: number, code: string) =>
  json(status, { error: { code, message: code, requestId: 'req-1' } });

/** The backend's subscription routes over an in-memory list. */
const fakeServer = (initial: readonly PushSubscriptionInfo[]) => {
  const server = { subscriptions: [...initial] };

  const change = (id: string, { method, body }: FetchRequest): Response => {
    const stored = server.subscriptions.find((subscription) => subscription.id === id);
    if (stored === undefined) return apiError(404, 'push-subscription-not-found');
    if (method === 'DELETE') {
      server.subscriptions = server.subscriptions.filter((other) => other !== stored);
      return new Response(null, { status: 204 });
    }
    const { label } = pushSubscriptionRenameRequestSchema.parse(JSON.parse(body ?? ''));
    const renamed = { ...stored, label };
    server.subscriptions = server.subscriptions.map((other) =>
      other === stored ? renamed : other,
    );
    return json(200, renamed);
  };

  const fetch = vi.fn((url: string, request: FetchRequest): Promise<Response> => {
    const id = /^\/api\/push\/subscriptions\/(.+)$/.exec(url)?.[1];
    return Promise.resolve(
      id === undefined ? json(200, { subscriptions: server.subscriptions }) : change(id, request),
    );
  });
  const changes = () =>
    fetch.mock.calls.filter(([, request]) => request.method !== 'GET').map(([url]) => url);
  return { server, fetch, changes };
};

type FakeServer = ReturnType<typeof fakeServer>;

/** Renders the whole notifications page: the state of this device and the list share the data. */
const renderPage = ({ fetch }: FakeServer, locale: Locale = 'en') => {
  const api = createApiClient({ baseUrl: '', auth: cookieAuth, fetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PushSection locale={locale} device={createPushDevice({ api })} />
      <PushSubscriptionsSection locale={locale} devices={createSubscribedDevices({ api })} />
    </QueryClientProvider>,
  );
};

const row = (label: string) => screen.findByRole('listitem', { name: label });

const clickInRow = async (label: string, button: string) => {
  fireEvent.click(within(await row(label)).getByRole('button', { name: button }));
};

const expectRowGone = (label: string) =>
  waitFor(() => {
    expect(screen.queryByRole('listitem', { name: label })).toBeNull();
  });

const zoned = (iso: string, locale: Locale) => ({
  instant: new Date(iso),
  locale,
  timeZone: 'Europe/Bratislava',
});

/** This browser is the subscribed phone. */
beforeEach(() => {
  localStorage.setItem('push-subscription-id', phone.id);
  const registration = { pushManager: { getSubscription: () => Promise.resolve({}) } };
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    maxTouchPoints: 0,
    serviceWorker: { getRegistration: () => Promise.resolve(registration) },
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('PushManager', vi.fn());
  vi.stubGlobal('Notification', { permission: 'granted' });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('PushSubscriptionsSection', () => {
  it('lists the devices and marks the one in use', async () => {
    renderPage(fakeServer([phone, laptop]));

    const phoneRow = await row('iPhone');
    expect(phoneRow.textContent).toContain('This device');
    expect(phoneRow.textContent).toContain('web.push.apple.com');
    expect(phoneRow.textContent).toContain(
      `Added ${formatDate(zoned(phone.createdAt, 'en'))} · Last notification delivered ${formatDateTime(zoned('2026-12-14T06:30:00.000Z', 'en'))}`,
    );
    expect(phoneRow.textContent).not.toContain('in a row');

    const laptopRow = await row('Laptop');
    expect(laptopRow.textContent).not.toContain('This device');
    expect(laptopRow.textContent).toContain('fcm.googleapis.com');
    expect(laptopRow.textContent).toContain('No notification delivered yet');
    expect(laptopRow.textContent).toContain(
      'Notifications are not being delivered · 3 failures in a row',
    );
  });

  it('says when no device is subscribed', async () => {
    renderPage(fakeServer([]));

    expect(await screen.findByText('No device has notifications enabled yet.')).toBeDefined();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it.each([
    {
      name: 'the server cannot be reached',
      answer: () => Promise.reject(new TypeError('Failed to fetch')),
      text: 'The server cannot be reached. Check your connection and try again.',
    },
    {
      name: 'the server has no VAPID keys',
      answer: () => Promise.resolve(apiError(404, 'not-found')),
      text: 'The server has no VAPID keys, so notifications cannot be used.',
    },
  ])('shows an error when $name', async ({ answer, text }) => {
    const server = fakeServer([phone]);
    server.fetch.mockImplementation(answer);
    renderPage(server);

    const section = screen.getByRole('region', { name: 'Devices with notifications' });
    expect((await within(section).findByRole('alert')).textContent).toBe(text);
  });

  it('renames a device', async () => {
    const server = fakeServer([phone, laptop]);
    renderPage(server);

    await clickInRow('Laptop', 'Rename');
    const input = screen.getByLabelText('Device name');
    expect(input).toHaveProperty('value', 'Laptop');
    fireEvent.change(input, { target: { value: '  Work laptop ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await row('Work laptop')).toBeDefined();
    expect(server.changes()).toEqual([`/api/push/subscriptions/${laptop.id}`]);
    await waitFor(() => {
      expect(screen.queryByLabelText('Device name')).toBeNull();
    });
  });

  it.each([
    { name: 'an empty', value: '  ', text: 'Enter a name for the device.' },
    { name: 'a too long', value: 'x'.repeat(65), text: 'At most 64 characters.' },
  ])('rejects $name name without calling the API', async ({ value, text }) => {
    const server = fakeServer([phone]);
    renderPage(server);

    await clickInRow('iPhone', 'Rename');
    fireEvent.change(screen.getByLabelText('Device name'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(text)).toBeDefined();
    expect(server.changes()).toEqual([]);
  });

  it('removes a device only after the confirmation', async () => {
    const server = fakeServer([phone, laptop]);
    renderPage(server);

    await clickInRow('Laptop', 'Remove');
    expect((await row('Laptop')).textContent).toContain('Remove the device “Laptop”?');
    await clickInRow('Laptop', 'Cancel');
    expect(server.changes()).toEqual([]);

    await clickInRow('Laptop', 'Remove');
    await clickInRow('Laptop', 'Remove device');

    await expectRowGone('Laptop');
    expect(server.changes()).toEqual([`/api/push/subscriptions/${laptop.id}`]);
    expect(await row('iPhone')).toBeDefined();
    expect(screen.getByText('Enabled on this device.')).toBeDefined();
  });

  it.each([
    { action: 'renaming', open: 'Rename', submit: 'Save' },
    { action: 'removing', open: 'Remove', submit: 'Remove device' },
  ])('drops a device that is already gone when $action it', async ({ open, submit }) => {
    const server = fakeServer([phone, laptop]);
    renderPage(server);
    await clickInRow('Laptop', open);
    server.server.subscriptions = [phone];

    await clickInRow('Laptop', submit);

    await expectRowGone('Laptop');
    expect(await row('iPhone')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the device and says why a removal failed', async () => {
    const server = fakeServer([phone, laptop]);
    renderPage(server);
    await clickInRow('Laptop', 'Remove');
    server.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await clickInRow('Laptop', 'Remove device');

    expect((await within(await row('Laptop')).findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
  });

  it('offers to enable push again after the device in use was removed', async () => {
    renderPage(fakeServer([phone]));
    expect(await screen.findByText('Enabled on this device.')).toBeDefined();

    await clickInRow('iPhone', 'Remove');
    await clickInRow('iPhone', 'Remove device');

    expect(await screen.findByRole('button', { name: 'Enable on this device' })).toBeDefined();
    expect(await screen.findByText('No device has notifications enabled yet.')).toBeDefined();
  });

  it('shows the texts in Slovak', async () => {
    renderPage(fakeServer([phone, laptop]), 'sk');

    expect(screen.getByRole('heading', { name: 'Zariadenia s upozorneniami' })).toBeDefined();
    const phoneRow = await row('iPhone');
    expect(phoneRow.textContent).toContain('Toto zariadenie');
    expect(phoneRow.textContent).toContain(`Pridané ${formatDate(zoned(phone.createdAt, 'sk'))}`);
    expect((await row('Laptop')).textContent).toContain(
      'Upozornenia sa nedarí doručiť · 3 zlyhania za sebou',
    );
    await clickInRow('Laptop', 'Odstrániť');
    expect((await row('Laptop')).textContent).toContain('Odstrániť zariadenie „Laptop“?');
  });
});
