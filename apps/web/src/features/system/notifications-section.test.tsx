// @vitest-environment jsdom
import { cookieAuth, createApiClient, type FetchLike } from '@projectu/core-api-client';
import { formatDateTime } from '@projectu/core-i18n';
import type { Locale, NotificationListResponse, NotificationStatus } from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNotificationListSource } from './notification-list.ts';
import { NotificationsSection } from './notifications-section.tsx';

afterEach(cleanup);

/** Items as the API sends them: the branded ids exist only after parsing. */
type WireItem = Omit<NotificationListResponse['recent'][number], 'id'>;
type WireList = { readonly upcoming: readonly WireItem[]; readonly recent: readonly WireItem[] };

const scheduledFor = '2026-12-20T17:00:00.000Z';
const sentAt = '2026-12-20T17:00:04.000Z';
const attemptedAt = '2026-12-20T17:00:03.000Z';

const pending: WireItem = {
  type: 'deadline_reminder',
  status: 'pending',
  scheduledFor,
  expiresAt: null,
  sentAt: null,
  lastError: null,
  deliveries: [],
};

const delivered = { status: 'sent', error: null, attemptedAt } as const;

const undelivered = (error: string) => ({ status: 'failed', error, attemptedAt }) as const;

const sent: WireItem = {
  ...pending,
  type: 'morning_brief',
  status: 'sent',
  sentAt,
  deliveries: [
    { channel: 'web_push', ...delivered },
    { channel: 'telegram', ...delivered },
  ],
};

const withIds = (items: readonly WireItem[], group: string) =>
  items.map((item, index) => ({
    ...item,
    id: `0192f3a4-5b6c-7d8e-${group}-${String(index).padStart(12, '0')}`,
  }));

const answering = ({ upcoming, recent }: WireList) =>
  vi.fn<FetchLike>(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({ upcoming: withIds(upcoming, '8f01'), recent: withIds(recent, '9f01') }),
      ),
    ),
  );

const renderSection = (fetch: FetchLike, locale: Locale = 'en') => {
  const api = createApiClient({ baseUrl: '', auth: cookieAuth, fetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsSection locale={locale} source={createNotificationListSource({ api })} />
    </QueryClientProvider>,
  );
};

const at = (instant: string, locale: Locale = 'en') =>
  formatDateTime({ instant: new Date(instant), locale, timeZone: 'Europe/Bratislava' });

const onlyRecent = async (item: WireItem, locale: Locale = 'en') => {
  renderSection(answering({ upcoming: [], recent: [item] }), locale);
  return screen.findByRole('listitem');
};

describe('NotificationsSection', () => {
  it('shows a loading state, then the upcoming and the recent notifications', async () => {
    const fetch = answering({
      upcoming: [pending, { ...pending, type: 'football_kickoff' }],
      recent: [sent],
    });
    renderSection(fetch);

    expect(screen.getByRole('region', { name: 'Notifications' })).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe('Loading the notifications…');

    const upcoming = await screen.findByRole('list', { name: 'Upcoming' });
    expect(screen.queryByRole('status')).toBeNull();
    const names = within(upcoming).getAllByRole('heading', { level: 4 });
    expect(names.map(({ textContent }) => textContent)).toEqual([
      'Deadline reminder',
      'Football kick-off',
    ]);
    const reminder = within(upcoming).getByRole('listitem', { name: 'Deadline reminder' });
    expect(reminder.textContent).toContain(`Scheduled for${at(scheduledFor)}`);
    expect(reminder.textContent).not.toContain('Sent at');

    const recent = screen.getByRole('list', { name: 'Recent' });
    const brief = within(recent).getByRole('listitem', { name: 'Morning brief' });
    expect(brief.textContent).toContain(`Sent at${at(sentAt)}`);
    expect(brief.textContent).toContain('Web PushDelivered');
    expect(brief.textContent).toContain('TelegramDelivered');

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/notifications',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it.each<{ status: NotificationStatus; en: string; sk: string; color: string }>([
    { status: 'pending', en: 'Waiting', sk: 'Čaká', color: 'text-muted' },
    { status: 'sending', en: 'Sending', sk: 'Odosiela sa', color: 'text-muted' },
    { status: 'sent', en: 'Sent', sk: 'Odoslané', color: 'text-success' },
    { status: 'failed', en: 'Failed', sk: 'Zlyhalo', color: 'text-accent' },
    { status: 'cancelled', en: 'Cancelled', sk: 'Zrušené', color: 'text-muted' },
    { status: 'expired', en: 'Expired', sk: 'Vypršalo', color: 'text-warning' },
  ])('says $status in words and colour', async ({ status, en, sk, color }) => {
    const english = await onlyRecent({ ...pending, status });
    expect(within(english).getByText(en).className).toContain(color);
    cleanup();

    const slovak = await onlyRecent({ ...pending, status }, 'sk');
    expect(within(slovak).getByText(sk).className).toContain(color);
  });

  it('shows one channel that delivered and one that failed', async () => {
    const row = await onlyRecent({
      ...sent,
      deliveries: [
        { channel: 'web_push', ...undelivered('Push service answered HTTP 500') },
        { channel: 'telegram', ...delivered },
      ],
    });

    expect(row.textContent).toContain(
      'Web PushNot delivered · Push service answered HTTP 500TelegramDelivered',
    );
    expect(within(row).getByText('Not delivered').className).toContain('text-accent');
    expect(within(row).getByText('Delivered').className).toContain('text-success');
    expect(within(row).queryByRole('link')).toBeNull();
  });

  it.each([
    {
      locale: 'en',
      sentence: 'Notifications are not enabled on any device.',
      link: 'Enable them in settings',
    },
    {
      locale: 'sk',
      sentence: 'Upozornenia nie sú povolené na žiadnom zariadení.',
      link: 'Povoliť v nastaveniach',
    },
  ] as const)(
    'explains a missing push subscription in $locale',
    async ({ locale, sentence, link }) => {
      const row = await onlyRecent(
        {
          ...pending,
          status: 'failed',
          lastError: 'web_push: No push subscription',
          deliveries: [{ channel: 'web_push', ...undelivered('No push subscription') }],
        },
        locale,
      );

      expect(row.textContent).toContain(sentence);
      expect(row.textContent).not.toContain('No push subscription');
      expect(within(row).getByRole('link', { name: link }).getAttribute('href')).toBe(
        '/settings/notifications',
      );
    },
  );

  it.each<{ name: string; item: WireItem; shown: boolean }>([
    {
      name: 'shows an error that no channel reports',
      item: { ...pending, status: 'failed', lastError: 'Rendering failed' },
      shown: true,
    },
    {
      name: 'shows the error of a later attempt that did not reach the channels',
      item: {
        ...pending,
        lastError: 'Rendering failed',
        deliveries: [{ channel: 'telegram', ...undelivered('Connection failed') }],
      },
      shown: true,
    },
    {
      name: 'does not repeat the errors of the channels',
      item: {
        ...pending,
        status: 'failed',
        lastError: 'web_push: Request timed out; telegram: Connection failed',
        deliveries: [
          { channel: 'web_push', ...undelivered('Request timed out') },
          { channel: 'telegram', ...undelivered('Connection failed') },
        ],
      },
      shown: false,
    },
    {
      name: 'leaves out the error of an attempt before the successful one',
      item: { ...sent, lastError: 'Rendering failed' },
      shown: false,
    },
  ])('$name', async ({ item, shown }) => {
    const row = await onlyRecent(item);

    expect(within(row).queryByText('Error') !== null).toBe(shown);
    expect(row.textContent.includes(`Error${item.lastError ?? ''}`)).toBe(shown);
  });

  it.each([
    {
      locale: 'en',
      texts: ['No notification is planned.', 'No notification has been sent yet.'],
    },
    {
      locale: 'sk',
      texts: [
        'Žiadne upozornenie nie je naplánované.',
        'Zatiaľ nebolo odoslané žiadne upozornenie.',
      ],
    },
  ] as const)('shows the empty lists in $locale', async ({ locale, texts }) => {
    renderSection(answering({ upcoming: [], recent: [] }), locale);

    for (const text of texts) {
      expect(await screen.findByText(text)).toBeDefined();
    }
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('names types, channels and times in Slovak', async () => {
    const row = await onlyRecent(sent, 'sk');

    expect(screen.getByRole('list', { name: 'Posledné' })).toBeDefined();
    expect(row.textContent).toContain('Ranný prehľad');
    expect(row.textContent).toContain(`Naplánované na${at(scheduledFor, 'sk')}`);
    expect(row.textContent).toContain(`Odoslané o${at(sentAt, 'sk')}`);
    expect(row.textContent).toContain('Web PushDoručené');
  });

  it('says why the notifications could not be loaded and keeps the heading', async () => {
    renderSection(() => Promise.reject(new TypeError('Failed to fetch')));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
    expect(screen.getByRole('heading', { name: 'Notifications', level: 2 })).toBeDefined();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
