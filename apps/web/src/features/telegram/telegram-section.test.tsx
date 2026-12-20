// @vitest-environment jsdom
import { cookieAuth, createApiClient } from '@projectu/core-api-client';
import type {
  Locale,
  TelegramTestFailureReason,
  TelegramTestResponse,
} from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../lib/unwrap.ts';
import { TelegramSection } from './telegram-section.tsx';
import { createSendTelegramTestMessage, type SendTelegramTestMessage } from './test-message.ts';
import type { LoadTelegramStatus } from './webhook-status.ts';

afterEach(cleanup);

const loadStatus: LoadTelegramStatus = () =>
  Promise.resolve({ status: 'registered', pendingUpdateCount: 0, lastDeliveryError: null });

const renderSection = (sendTestMessage: SendTelegramTestMessage, locale: Locale = 'en') => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TelegramSection locale={locale} sendTestMessage={sendTestMessage} loadStatus={loadStatus} />
    </QueryClientProvider>,
  );
};

const fakeSend = () =>
  vi.fn<SendTelegramTestMessage>(() => Promise.resolve({ status: 'delivered' }));

const clickTest = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Send test message' }));
};

describe('TelegramSection', () => {
  it('shows whether messages to the bot reach the app', async () => {
    renderSection(fakeSend());

    expect(
      await screen.findByText('Telegram delivers the messages you send to the bot to this app.'),
    ).toBeDefined();
  });

  it('sends nothing until the button is pressed', () => {
    const send = fakeSend();
    renderSection(send);

    expect(screen.getByRole('region', { name: 'Telegram' })).toBeDefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('disables the button while sending, then says that the message was sent', async () => {
    const answer = Promise.withResolvers<TelegramTestResponse>();
    const send = fakeSend().mockReturnValueOnce(answer.promise);
    renderSection(send);
    clickTest();

    const pending = await screen.findByRole('button', { name: 'Sending…' });
    expect(pending.hasAttribute('disabled')).toBe(true);

    answer.resolve({ status: 'delivered' });

    expect(await screen.findByText('Sent. The message is in your Telegram chat.')).toBeDefined();
    expect(send).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each<{ reason: TelegramTestFailureReason; locale: Locale; button: string; text: string }>([
    {
      reason: 'rejected',
      locale: 'en',
      button: 'Send test message',
      text: 'Telegram refused the message. Check the bot token and the chat ID on the server, and that the bot is not blocked.',
    },
    {
      reason: 'rate-limited',
      locale: 'en',
      button: 'Send test message',
      text: 'Telegram is limiting messages from the bot right now. Try again later.',
    },
    {
      reason: 'unreachable',
      locale: 'en',
      button: 'Send test message',
      text: 'The server got no usable answer from Telegram. Try again later.',
    },
    {
      reason: 'rejected',
      locale: 'sk',
      button: 'Poslať testovaciu správu',
      text: 'Telegram správu odmietol. Skontroluj token bota a ID chatu na serveri a to, či bot nie je zablokovaný.',
    },
    {
      reason: 'rate-limited',
      locale: 'sk',
      button: 'Poslať testovaciu správu',
      text: 'Telegram teraz obmedzuje správy od bota. Skús to neskôr.',
    },
    {
      reason: 'unreachable',
      locale: 'sk',
      button: 'Poslať testovaciu správu',
      text: 'Server nedostal od Telegramu použiteľnú odpoveď. Skús to neskôr.',
    },
  ])('explains the failure $reason in $locale', async ({ reason, locale, button, text }) => {
    renderSection(fakeSend().mockResolvedValueOnce({ status: 'failed', reason }), locale);
    fireEvent.click(screen.getByRole('button', { name: button }));

    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('says that the server cannot be reached', async () => {
    const error = new ApiRequestError({ kind: 'network', cause: new TypeError('Failed to fetch') });
    renderSection(fakeSend().mockRejectedValueOnce(error));
    clickTest();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
  });

  it('replaces the failure with the outcome of the next attempt', async () => {
    renderSection(fakeSend().mockResolvedValueOnce({ status: 'failed', reason: 'unreachable' }));
    clickTest();
    await screen.findByRole('alert');
    clickTest();

    expect(await screen.findByText('Sent. The message is in your Telegram chat.')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the texts in Slovak', async () => {
    renderSection(fakeSend(), 'sk');
    fireEvent.click(screen.getByRole('button', { name: 'Poslať testovaciu správu' }));

    expect(
      await screen.findByText('Odoslané. Správa je v tvojom chate v Telegrame.'),
    ).toBeDefined();
  });
});

describe('TelegramSection over the API', () => {
  const renderWithResponse = ({ status, body }: { status: number; body: object }) => {
    const fetch = vi.fn(() =>
      Promise.resolve({
        ok: status < 300,
        status,
        text: () => Promise.resolve(JSON.stringify(body)),
      }),
    );
    const api = createApiClient({ baseUrl: '', auth: cookieAuth, fetch });
    renderSection(createSendTelegramTestMessage({ api }));
    return fetch;
  };

  it('posts to the test route', async () => {
    const fetch = renderWithResponse({ status: 200, body: { status: 'delivered' } });
    clickTest();

    expect(await screen.findByText('Sent. The message is in your Telegram chat.')).toBeDefined();
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/telegram/test',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('says that the server has no bot when the route does not exist', async () => {
    renderWithResponse({
      status: 404,
      body: { error: { code: 'not-found', message: 'Not found' } },
    });
    clickTest();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The bot is not set up on the server: the bot token or the chat ID is missing.',
    );
  });
});
