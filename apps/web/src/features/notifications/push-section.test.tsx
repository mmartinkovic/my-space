// @vitest-environment jsdom
import { cookieAuth, createApiClient } from '@projectu/core-api-client';
import type { Locale, PushTestResponse } from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../lib/unwrap.ts';
import {
  createPushDevice,
  PushPermissionError,
  type PushDevice,
  type PushDeviceState,
} from './push-device.ts';
import { PushSection } from './push-section.tsx';

afterEach(cleanup);

const renderSection = (device: PushDevice, locale: Locale = 'en') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PushSection locale={locale} device={device} />
    </QueryClientProvider>,
  );
};

const fakeDevice = (initial: PushDeviceState) => {
  const browser = { state: initial };
  return {
    browser,
    state: vi.fn<PushDevice['state']>(() => Promise.resolve(browser.state)),
    enable: vi.fn<PushDevice['enable']>(() => {
      browser.state = 'on';
      return Promise.resolve();
    }),
    sendTest: vi.fn<PushDevice['sendTest']>(() =>
      Promise.resolve({ delivered: 1, failed: 0, removed: 0 }),
    ),
  };
};

const enableButton = () => screen.queryByRole('button', { name: 'Enable on this device' });
const testButton = () => screen.getByRole('button', { name: 'Send test notification' });

describe('PushSection on iOS', () => {
  const renderOnIphone = ({ standalone }: { standalone: boolean }) => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
      serviceWorker: { getRegistration: () => Promise.resolve(undefined) },
    });
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: standalone && query === '(display-mode: standalone)',
    }));
    vi.stubGlobal('PushManager', vi.fn());
    vi.stubGlobal('Notification', { permission: 'default' });
    const fetch = () => Promise.reject(new Error('No request expected'));
    renderSection(
      createPushDevice({ api: createApiClient({ baseUrl: '', auth: cookieAuth, fetch }) }),
    );
  };

  it('offers to enable push in the installed app', async () => {
    renderOnIphone({ standalone: true });

    expect(await screen.findByRole('button', { name: 'Enable on this device' })).toBeDefined();
  });

  it('hides the button in a browser tab', async () => {
    renderOnIphone({ standalone: false });

    expect(await screen.findByText(/only in the app opened from the Home Screen/)).toBeDefined();
    expect(enableButton()).toBeNull();
  });
});

describe('PushSection', () => {
  it('asks for nothing until the button is tapped, then shows push as enabled', async () => {
    const device = fakeDevice('off');
    renderSection(device);
    const button = await screen.findByRole('button', { name: 'Enable on this device' });
    expect(device.enable).not.toHaveBeenCalled();

    fireEvent.click(button);

    expect(await screen.findByText('Enabled on this device.')).toBeDefined();
    expect(device.enable).toHaveBeenCalledOnce();
    expect(enableButton()).toBeNull();
  });

  it('explains blocked notifications instead of offering the button', async () => {
    const device = fakeDevice('off');
    device.enable.mockImplementationOnce(() => {
      device.browser.state = 'blocked';
      return Promise.reject(new PushPermissionError());
    });
    renderSection(device);
    fireEvent.click(await screen.findByRole('button', { name: 'Enable on this device' }));

    expect(await screen.findByText(/Notifications are blocked for this app/)).toBeDefined();
    expect(enableButton()).toBeNull();
  });

  it.each([
    { error: new PushPermissionError(), text: 'Notifications were not allowed.' },
    { error: new Error('AbortError'), text: 'Notifications could not be enabled. Try again.' },
    {
      error: new ApiRequestError({ kind: 'network', cause: new TypeError('Failed to fetch') }),
      text: 'The server cannot be reached. Check your connection and try again.',
    },
    {
      error: new ApiRequestError({ kind: 'api', status: 404, code: 'not-found', message: '' }),
      text: 'The server has no VAPID keys, so notifications cannot be used.',
    },
  ])('shows "$text" and keeps the button', async ({ error, text }) => {
    const device = fakeDevice('off');
    device.enable.mockRejectedValueOnce(error);
    renderSection(device);
    fireEvent.click(await screen.findByRole('button', { name: 'Enable on this device' }));

    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(enableButton()).not.toBeNull();
  });

  it.each<{ result: PushTestResponse; text: string }>([
    { result: { delivered: 2, failed: 0, removed: 0 }, text: 'Sent to 2 devices.' },
    {
      result: { delivered: 1, failed: 1, removed: 1 },
      text: 'Sent to 1 device. Failed on 2 devices.',
    },
    { result: { delivered: 0, failed: 0, removed: 1 }, text: 'Failed on 1 device.' },
    {
      result: { delivered: 0, failed: 0, removed: 0 },
      text: 'Notifications are not enabled on any device yet.',
    },
  ])('reports the test notification: $text', async ({ result, text }) => {
    const device = fakeDevice('on');
    device.sendTest.mockResolvedValueOnce(result);
    renderSection(device);
    fireEvent.click(testButton());

    expect(await screen.findByText(text)).toBeDefined();
  });

  it('offers to enable push again when the test deleted the subscription', async () => {
    const device = fakeDevice('on');
    device.sendTest.mockImplementationOnce(() => {
      device.browser.state = 'off';
      return Promise.resolve({ delivered: 0, failed: 0, removed: 1 });
    });
    renderSection(device);
    await screen.findByText('Enabled on this device.');
    fireEvent.click(testButton());

    expect(await screen.findByRole('button', { name: 'Enable on this device' })).toBeDefined();
  });

  it('shows the texts in Slovak', async () => {
    renderSection(fakeDevice('on'), 'sk');

    expect(await screen.findByText('Na tomto zariadení sú zapnuté.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Poslať testovacie upozornenie' }));
    expect(await screen.findByText('Odoslané na 1 zariadenie.')).toBeDefined();
  });
});
