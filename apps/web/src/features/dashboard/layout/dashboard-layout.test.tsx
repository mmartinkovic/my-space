// @vitest-environment jsdom
import { formatDateTime } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { onlineManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { displayTimeZone } from '../../../lib/display-time-zone.ts';
import { ApiRequestError } from '../../../lib/unwrap.ts';
import { WidgetQuery } from '../widget-boundary/widget-query.tsx';
import { DashboardLayout, type DashboardWidget } from './dashboard-layout.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

const networkError = () =>
  new ApiRequestError({ kind: 'network', cause: new TypeError('Failed to fetch') });

type Load = () => Promise<string>;

const QueryContent = ({ locale, load }: { readonly locale: Locale; readonly load: Load }) => {
  const query = useQuery({ queryKey: ['weather'], queryFn: load });
  return (
    <WidgetQuery locale={locale} query={query}>
      {(data) => <p>{data}</p>}
    </WidgetQuery>
  );
};

const sibling: DashboardWidget = { id: 'inbox', title: 'Inbox', content: <p>3 notes</p> };

const createClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const renderWeather = ({ locale = 'en', load }: { locale?: Locale; load: Load }) => {
  const queryClient = createClient();
  const weather = {
    id: 'weather',
    title: 'Weather',
    content: <QueryContent locale={locale} load={load} />,
  };
  render(
    <QueryClientProvider client={queryClient}>
      <DashboardLayout locale={locale} widgets={[weather, sibling]} />
    </QueryClientProvider>,
  );
  return queryClient;
};

const card = (name: string) => within(screen.getByRole('region', { name }));

const expectSiblingIntact = () => {
  const inbox = card('Inbox');
  expect(inbox.getByText('3 notes')).toBeDefined();
  expect(inbox.queryByRole('alert')).toBeNull();
  expect(inbox.queryByText(/^(Outdated|Neaktuálne)/)).toBeNull();
};

describe('DashboardLayout', () => {
  it('shows the widgets as titled cards in the given order', () => {
    const widgets = [{ id: 'brief', title: 'Brief', content: <p>Quiet day</p> }, sibling];
    render(<DashboardLayout locale="en" widgets={widgets} />);

    const titles = screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent);
    expect(titles).toEqual(['Brief', 'Inbox']);
    expect(card('Brief').getByText('Quiet day')).toBeDefined();
  });

  it.each([
    { locale: 'sk', message: 'Túto časť sa nepodarilo zobraziť.', retry: 'Skúsiť znova' },
    { locale: 'en', message: 'This section could not be shown.', retry: 'Try again' },
  ] as const)('contains a crashing widget in its card ($locale)', ({ locale, message, retry }) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = { current: true };
    const Crashing = () => {
      if (broken.current) throw new Error('widget bug');
      return <p>Recovered</p>;
    };
    const widgets = [{ id: 'weather', title: 'Weather', content: <Crashing /> }, sibling];
    render(<DashboardLayout locale={locale} widgets={widgets} />);

    expect(card('Weather').getByRole('alert').textContent).toBe(message);
    expectSiblingIntact();
    expect(consoleError).toHaveBeenCalled();

    broken.current = false;
    fireEvent.click(card('Weather').getByRole('button', { name: retry }));
    expect(card('Weather').getByText('Recovered')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('still renders the page on the server when a widget crashes there', () => {
    const Crashing = () => {
      throw new Error('widget bug');
    };
    const widgets = [{ id: 'weather', title: 'Weather', content: <Crashing /> }, sibling];
    const html = renderToString(<DashboardLayout locale="en" widgets={widgets} />);

    expect(html).toContain('Loading…');
    expect(html).toContain('3 notes');
  });
});

describe('WidgetQuery', () => {
  it('shows a loading state until the data arrives', async () => {
    renderWeather({ load: () => Promise.resolve('Sunny') });

    expect(card('Weather').getByRole('status').textContent).toBe('Loading…');
    expect(await card('Weather').findByText('Sunny')).toBeDefined();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(/^Outdated/)).toBeNull();
  });

  it('shows why loading failed in its own card and loads again on retry', async () => {
    const load = vi.fn<Load>().mockRejectedValueOnce(networkError()).mockResolvedValue('Sunny');
    renderWeather({ load });

    expect((await card('Weather').findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
    expectSiblingIntact();

    fireEvent.click(card('Weather').getByRole('button', { name: 'Try again' }));
    expect(await card('Weather').findByText('Sunny')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    { locale: 'sk', text: (date: string) => `Neaktuálne · aktualizované ${date}` },
    { locale: 'en', text: (date: string) => `Outdated · updated ${date}` },
  ] as const)('keeps the data and marks it stale when reloading fails ($locale)', async (texts) => {
    const { locale, text } = texts;
    const load = vi.fn<Load>().mockResolvedValueOnce('Sunny').mockRejectedValueOnce(networkError());
    const queryClient = renderWeather({ locale, load });
    await card('Weather').findByText('Sunny');
    const instant = new Date(queryClient.getQueryState(['weather'])?.dataUpdatedAt ?? Number.NaN);

    await act(() => queryClient.invalidateQueries());

    const date = formatDateTime({ instant, locale, timeZone: displayTimeZone });
    expect(await card('Weather').findByText(text(date))).toBeDefined();
    expect(card('Weather').getByText('Sunny')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expectSiblingIntact();

    load.mockResolvedValueOnce('Cloudy');
    await act(() => queryClient.invalidateQueries());
    expect(await card('Weather').findByText('Cloudy')).toBeDefined();
    expect(screen.queryByText(text(date))).toBeNull();
  });

  it('marks the data stale while the device is offline', async () => {
    const queryClient = renderWeather({ load: () => Promise.resolve('Sunny') });
    await card('Weather').findByText('Sunny');

    onlineManager.setOnline(false);
    act(() => void queryClient.invalidateQueries());

    expect(await card('Weather').findByText(/^Outdated/)).toBeDefined();
    expect(card('Weather').getByText('Sunny')).toBeDefined();
  });

  it('does not load forever when the device is offline from the start', async () => {
    onlineManager.setOnline(false);
    renderWeather({ load: () => Promise.resolve('Sunny') });

    expect((await card('Weather').findByRole('alert')).textContent).toContain(
      'The server cannot be reached.',
    );
    act(() => {
      onlineManager.setOnline(true);
    });
    expect(await card('Weather').findByText('Sunny')).toBeDefined();
  });
});
