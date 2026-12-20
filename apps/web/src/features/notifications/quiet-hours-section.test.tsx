// @vitest-environment jsdom
import { cookieAuth, createApiClient, type FetchRequest } from '@projectu/core-api-client';
import {
  notificationSettingsUpdateRequestSchema,
  type Locale,
  type NotificationSettings,
} from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNotificationSettingsApi } from './notification-settings.ts';
import { QuietHoursSection } from './quiet-hours-section.tsx';

afterEach(cleanup);

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const parseBody = (body: string | undefined): unknown => JSON.parse(body ?? '');

/** The backend's settings routes over in-memory settings; `refuse` makes every PATCH fail. */
const fakeServer = (quietHours: NotificationSettings['quietHours']) => {
  const server: { settings: NotificationSettings; refuse: boolean; reads: boolean } = {
    settings: { quietHours, preferences: [] },
    refuse: false,
    reads: true,
  };

  const update = (body: string | undefined): Response => {
    if (server.refuse) {
      return json(429, { error: { code: 'rate-limited', message: 'Slow down', requestId: 'r' } });
    }
    const request = notificationSettingsUpdateRequestSchema.parse(parseBody(body));
    server.settings = { ...server.settings, ...request };
    return json(200, server.settings);
  };

  const fetch = vi.fn((_url: string, { method, body }: FetchRequest): Promise<Response> => {
    if (method === 'PATCH') return Promise.resolve(update(body));
    return server.reads
      ? Promise.resolve(json(200, server.settings))
      : Promise.reject(new TypeError('Failed to fetch'));
  });
  const patches = () =>
    fetch.mock.calls
      .filter(([, request]) => request.method === 'PATCH')
      .map(([, request]) => parseBody(request.body));
  return { server, fetch, patches };
};

type FakeServer = ReturnType<typeof fakeServer>;

const renderSection = ({ fetch }: FakeServer, locale: Locale = 'en') => {
  const api = createApiClient({ baseUrl: '', auth: cookieAuth, fetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <QuietHoursSection locale={locale} settingsApi={createNotificationSettingsApi({ api })} />
    </QueryClientProvider>,
  );
};

const timeInput = async (label: string) => {
  const input = await screen.findByLabelText(label);
  if (!(input instanceof HTMLInputElement)) throw new Error(`${label} is not an input`);
  return input;
};

const enterTime = async (label: string, value: string) => {
  fireEvent.change(await timeInput(label), { target: { value } });
};

describe('QuietHoursSection', () => {
  it('shows the stored window and saves both times together', async () => {
    const fake = fakeServer({ start: '22:00', end: '07:00' });
    renderSection(fake);

    expect(screen.getByRole('status').textContent).toBe('Loading the notification settings…');
    expect((await timeInput('Start')).value).toBe('22:00');
    expect((await timeInput('End')).value).toBe('07:00');
    expect(
      screen.getByText('The same time for start and end switches quiet hours off.'),
    ).toBeDefined();
    expect(
      screen.getByText('The morning brief and security events are sent even during quiet hours.'),
    ).toBeDefined();
    expect(screen.queryByText('Quiet hours are off.')).toBeNull();

    await enterTime('Start', '23:30');
    await enterTime('End', '06:00');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect((await screen.findByRole('status')).textContent).toBe('Saved.');
    expect(fake.patches()).toEqual([{ quietHours: { start: '23:30', end: '06:00' } }]);
    expect(fake.server.settings.quietHours).toEqual({ start: '23:30', end: '06:00' });
  });

  it('says that quiet hours are off once the same time is stored twice', async () => {
    const fake = fakeServer({ start: '22:00', end: '07:00' });
    renderSection(fake);

    await enterTime('End', '22:00');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Quiet hours are off.')).toBeDefined();
    expect(fake.patches()).toEqual([{ quietHours: { start: '22:00', end: '22:00' } }]);
  });

  it('refuses an empty time without calling the server', async () => {
    const fake = fakeServer({ start: '22:00', end: '07:00' });
    renderSection(fake);

    await enterTime('Start', '');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Enter a time as HH:mm.')).toBeDefined();
    expect((await timeInput('Start')).getAttribute('aria-invalid')).toBe('true');
    expect((await timeInput('End')).getAttribute('aria-invalid')).toBe('false');
    expect(fake.patches()).toEqual([]);

    await enterTime('Start', '21:00');
    expect(screen.queryByText('Enter a time as HH:mm.')).toBeNull();
  });

  it('keeps the entered times and says why a save was refused', async () => {
    const fake = fakeServer({ start: '22:00', end: '07:00' });
    fake.server.refuse = true;
    renderSection(fake);

    await enterTime('Start', '21:00');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many attempts. Wait a moment and try again.',
    );
    expect((await timeInput('Start')).value).toBe('21:00');
    expect(fake.server.settings.quietHours).toEqual({ start: '22:00', end: '07:00' });
  });

  it('shows why the settings could not be loaded', async () => {
    const fake = fakeServer({ start: '22:00', end: '07:00' });
    fake.server.reads = false;
    renderSection(fake);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('speaks Slovak', async () => {
    const fake = fakeServer({ start: '07:00', end: '07:00' });
    renderSection(fake, 'sk');

    expect(screen.getByRole('heading', { name: 'Tiché hodiny' })).toBeDefined();
    expect((await timeInput('Začiatok')).value).toBe('07:00');
    expect((await timeInput('Koniec')).value).toBe('07:00');
    expect(screen.getByText('Tiché hodiny sú vypnuté.')).toBeDefined();
    expect(
      screen.getByText('Ranný prehľad a bezpečnostné udalosti prídu aj počas tichých hodín.'),
    ).toBeDefined();

    await enterTime('Koniec', '');
    fireEvent.click(screen.getByRole('button', { name: 'Uložiť' }));
    expect(await screen.findByText('Zadaj čas v tvare HH:mm.')).toBeDefined();
  });
});
