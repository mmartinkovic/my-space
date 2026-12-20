// @vitest-environment jsdom
import { cookieAuth, createApiClient } from '@projectu/core-api-client';
import { formatDateTime } from '@projectu/core-i18n';
import type { Locale, TelegramStatusResponse } from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../lib/unwrap.ts';
import { WebhookStatusView } from './webhook-status-view.tsx';
import { createLoadTelegramStatus, type LoadTelegramStatus } from './webhook-status.ts';

afterEach(cleanup);

const whoamiCommand = 'docker compose run --rm backend node src/cli.ts telegram:whoami';
const setWebhookCommand = 'docker compose run --rm backend node src/cli.ts telegram:set-webhook';

const registered: TelegramStatusResponse = {
  status: 'registered',
  pendingUpdateCount: 0,
  lastDeliveryError: null,
};
const registeredText = 'Telegram delivers the messages you send to the bot to this app.';

const networkError = new ApiRequestError({
  kind: 'network',
  cause: new TypeError('Failed to fetch'),
});

const renderView = (loadStatus: LoadTelegramStatus, locale: Locale = 'en') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <WebhookStatusView locale={locale} loadStatus={loadStatus} />
    </QueryClientProvider>,
  );
};

const fakeLoad = (status: TelegramStatusResponse) =>
  vi.fn<LoadTelegramStatus>(() => Promise.resolve(status));

const valueOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

describe('WebhookStatusView', () => {
  it('shows a loading state until the status arrives', async () => {
    renderView(fakeLoad(registered));

    expect(screen.getByRole('status').textContent).toBe('Checking the bot…');
    expect(await screen.findByText(registeredText)).toBeDefined();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each<{
    locale: Locale;
    response: TelegramStatusResponse;
    text: string;
    commands: readonly string[];
  }>([
    {
      locale: 'en',
      response: { status: 'not-configured' },
      text: 'The server does not accept messages for the bot. The .env file must contain TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and TELEGRAM_ALLOWED_CHAT_ID.',
      commands: [whoamiCommand, setWebhookCommand],
    },
    { locale: 'en', response: registered, text: registeredText, commands: [] },
    {
      locale: 'en',
      response: { status: 'other-url', pendingUpdateCount: 2 },
      text: 'Telegram delivers messages for the bot to another address, not to this app.',
      commands: [setWebhookCommand],
    },
    {
      locale: 'en',
      response: { status: 'not-registered', pendingUpdateCount: 2 },
      text: 'Telegram does not know where to deliver messages for the bot.',
      commands: [setWebhookCommand],
    },
    {
      locale: 'sk',
      response: { status: 'not-configured' },
      text: 'Server správy pre bota neprijíma. V súbore .env musia byť TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET a TELEGRAM_ALLOWED_CHAT_ID.',
      commands: [whoamiCommand, setWebhookCommand],
    },
    {
      locale: 'sk',
      response: registered,
      text: 'Správy, ktoré pošleš botovi, doručuje Telegram tejto aplikácii.',
      commands: [],
    },
    {
      locale: 'sk',
      response: { status: 'other-url', pendingUpdateCount: 2 },
      text: 'Telegram doručuje správy pre bota na inú adresu, nie tejto aplikácii.',
      commands: [setWebhookCommand],
    },
    {
      locale: 'sk',
      response: { status: 'not-registered', pendingUpdateCount: 2 },
      text: 'Telegram nevie, kam má správy pre bota doručovať.',
      commands: [setWebhookCommand],
    },
  ])(
    'explains $response.status in $locale with the commands to run',
    async ({ locale, response, text, commands }) => {
      const { container } = renderView(fakeLoad(response), locale);

      expect(await screen.findByText(text)).toBeDefined();
      const shown = [...container.querySelectorAll('code')].map((code) => code.textContent);
      expect(shown).toEqual(commands);
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it.each<TelegramStatusResponse>([
    { ...registered, pendingUpdateCount: 3 },
    { status: 'other-url', pendingUpdateCount: 3 },
    { status: 'not-registered', pendingUpdateCount: 3 },
  ])('shows the waiting updates of $status', async (response) => {
    renderView(fakeLoad(response));

    await screen.findByText('Waiting for delivery');
    expect(valueOf('Waiting for delivery')).toBe('3');
  });

  it('shows the last delivery error with its time', async () => {
    const at = '2026-12-20T09:30:00.000Z';
    const message = 'Wrong response from the webhook: 502 Bad Gateway';
    renderView(fakeLoad({ ...registered, lastDeliveryError: { at, message } }));

    await screen.findByText('Last delivery error');
    expect(valueOf('Last delivery error')).toBe(message);
    expect(valueOf('Time of the error')).toBe(
      formatDateTime({ instant: new Date(at), locale: 'en', timeZone: 'Europe/Bratislava' }),
    );
    expect(screen.queryByText('Telegram reports no delivery error.')).toBeNull();
  });

  it('says that there is no delivery error', async () => {
    renderView(fakeLoad(registered));

    expect(await screen.findByText('Telegram reports no delivery error.')).toBeDefined();
    expect(screen.queryByText('Last delivery error')).toBeNull();
  });

  it.each<{ locale: Locale; text: string; button: string; checking: string }>([
    {
      locale: 'en',
      text: 'The bot could not be checked: the server got no usable answer from Telegram.',
      button: 'Try again',
      checking: 'Checking the bot…',
    },
    {
      locale: 'sk',
      text: 'Stav bota sa nepodarilo zistiť: server nedostal od Telegramu použiteľnú odpoveď.',
      button: 'Skúsiť znova',
      checking: 'Zisťujem stav bota…',
    },
  ])(
    'checks again when Telegram did not answer, in $locale',
    async ({ locale, text, button, checking }) => {
      const answer = Promise.withResolvers<TelegramStatusResponse>();
      const load = fakeLoad({ status: 'unreachable' })
        .mockResolvedValueOnce({ status: 'unreachable' })
        .mockReturnValueOnce(answer.promise);
      renderView(load, locale);

      expect((await screen.findByRole('alert')).textContent).toBe(text);
      fireEvent.click(screen.getByRole('button', { name: button }));
      const pending = await screen.findByRole('button', { name: checking });
      expect(pending.hasAttribute('disabled')).toBe(true);

      answer.resolve({ status: 'not-configured' });

      expect(await screen.findByText(setWebhookCommand)).toBeDefined();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(load).toHaveBeenCalledTimes(2);
    },
  );

  it('loads again after the server could not be reached', async () => {
    const load = fakeLoad(registered).mockRejectedValueOnce(networkError);
    renderView(load);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(registeredText)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reads the status route', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify(registered)),
      }),
    );
    const api = createApiClient({ baseUrl: '', auth: cookieAuth, fetch });
    renderView(createLoadTelegramStatus({ api }));

    expect(await screen.findByText(registeredText)).toBeDefined();
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/telegram/status',
      expect.objectContaining({ method: 'GET' }),
    );
  });
});
