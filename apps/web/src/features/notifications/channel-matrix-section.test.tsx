// @vitest-environment jsdom
import { cookieAuth, createApiClient, type FetchRequest } from '@projectu/core-api-client';
import {
  channels,
  notificationSettingsUpdateRequestSchema,
  notificationTypes,
  type Locale,
  type NotificationSettings,
} from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChannelMatrixSection } from './channel-matrix-section.tsx';
import { createNotificationSettingsApi } from './notification-settings.ts';

afterEach(cleanup);

const offEverywhere = new Set(['budget_limit']);
const pushOnly = new Set(['football_kickoff', 'f1_session_start']);

/** Default routing of features/notifications.md, with `budget_limit` switched off on both. */
const storedSettings = (): NotificationSettings => ({
  quietHours: { start: '22:00', end: '07:00' },
  preferences: notificationTypes.flatMap((type) =>
    channels.map((channel) => ({
      type,
      channel,
      enabled: !offEverywhere.has(type) && (channel === 'web_push' || !pushOnly.has(type)),
    })),
  ),
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const apiError = (status: number, code: string) =>
  json(status, { error: { code, message: code, requestId: 'req-1' } });

const parseBody = (body: string | undefined): unknown => JSON.parse(body ?? '');

type Refusal = { readonly status: number; readonly code: string };

/** The backend's settings routes over in-memory settings; `refuse` makes the next PATCH fail. */
const fakeServer = () => {
  const server: { settings: NotificationSettings; refuse: Refusal | null; reads: boolean } = {
    settings: storedSettings(),
    refuse: null,
    reads: true,
  };

  const update = (body: string | undefined): Response => {
    if (server.refuse !== null) return apiError(server.refuse.status, server.refuse.code);
    const { preferences = [] } = notificationSettingsUpdateRequestSchema.parse(
      JSON.parse(body ?? ''),
    );
    server.settings = {
      ...server.settings,
      preferences: server.settings.preferences.map(
        (stored) =>
          preferences.find(
            (changed) => changed.type === stored.type && changed.channel === stored.channel,
          ) ?? stored,
      ),
    };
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
      <ChannelMatrixSection locale={locale} settingsApi={createNotificationSettingsApi({ api })} />
    </QueryClientProvider>,
  );
};

const switchFor = (name: string) => screen.findByRole('switch', { name });

const isChecked = (element: HTMLElement) =>
  element instanceof HTMLInputElement ? element.checked : null;

describe('ChannelMatrixSection', () => {
  it('shows the stored state of every pair', async () => {
    renderSection(fakeServer());

    expect(screen.getByRole('status').textContent).toBe('Loading the notification settings…');
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(isChecked(await switchFor('Morning brief: Web Push'))).toBe(true);
    expect(isChecked(await switchFor('Morning brief: Telegram'))).toBe(true);
    expect(isChecked(await switchFor('Football kick-off: Web Push'))).toBe(true);
    expect(isChecked(await switchFor('Football kick-off: Telegram'))).toBe(false);
    expect(screen.getAllByRole('switch')).toHaveLength(16);

    const budget = screen.getByRole('listitem', { name: 'Budget limit' });
    expect(budget.textContent).toContain('Not sent anywhere.');
    const kickoff = screen.getByRole('listitem', { name: 'Football kick-off' });
    expect(kickoff.textContent).not.toContain('Not sent anywhere.');
  });

  it('saves exactly the changed pair when a switch is tapped', async () => {
    const fake = fakeServer();
    renderSection(fake);

    fireEvent.click(await switchFor('Football kick-off: Telegram'));

    await waitFor(() => {
      expect(fake.patches()).toEqual([
        { preferences: [{ type: 'football_kickoff', channel: 'telegram', enabled: true }] },
      ]);
    });
    await waitFor(async () => {
      expect(isChecked(await switchFor('Football kick-off: Telegram'))).toBe(true);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that a type is sent nowhere once its last channel is switched off', async () => {
    const fake = fakeServer();
    renderSection(fake);

    fireEvent.click(await switchFor('Football kick-off: Web Push'));

    const kickoff = await screen.findByRole('listitem', { name: 'Football kick-off' });
    await waitFor(() => {
      expect(kickoff.textContent).toContain('Not sent anywhere.');
    });
  });

  it('returns a refused change to the stored value and says why', async () => {
    const fake = fakeServer();
    fake.server.refuse = { status: 400, code: 'validation' };
    renderSection(fake);

    fireEvent.click(await switchFor('Morning brief: Telegram'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'The change for Telegram was not saved. The entered details are not valid.',
    );
    expect(isChecked(await switchFor('Morning brief: Telegram'))).toBe(true);
    const brief = screen.getByRole('listitem', { name: 'Morning brief' });
    expect(within(brief).getByRole('alert')).toBe(alert);
  });

  it('shows why the settings could not be loaded', async () => {
    const fake = fakeServer();
    fake.server.reads = false;
    renderSection(fake);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });

  it('speaks Slovak', async () => {
    const fake = fakeServer();
    renderSection(fake, 'sk');

    expect(screen.getByRole('heading', { name: 'Kam chodia upozornenia' })).toBeDefined();
    expect(isChecked(await switchFor('Ranný prehľad: Web Push'))).toBe(true);
    expect(isChecked(await switchFor('Začiatok futbalového zápasu: Telegram'))).toBe(false);
    expect(screen.getByRole('listitem', { name: 'Limit rozpočtu' }).textContent).toContain(
      'Neposiela sa nikam.',
    );

    fake.server.refuse = { status: 400, code: 'validation' };
    fireEvent.click(await switchFor('Systém: Telegram'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Zmena pre Telegram sa neuložila. Zadané údaje nie sú platné.',
    );
  });
});
