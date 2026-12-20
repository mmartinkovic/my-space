// @vitest-environment jsdom
import { cookieAuth, createApiClient, type FetchLike } from '@projectu/core-api-client';
import type { Locale, WhoamiResponse } from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWhoamiSource, type WhoamiSource } from './whoami.ts';
import { WhoamiView } from './whoami-view.tsx';

afterEach(cleanup);

const ipv4: WhoamiResponse = {
  ip: '203.0.113.7',
  ipVersion: 4,
  headers: [
    { name: 'accept-language', value: 'sk-SK,sk;q=0.9,en;q=0.8' },
    { name: 'user-agent', value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X)' },
  ],
};

const ipv6: WhoamiResponse = { ip: '2001:db8::1', ipVersion: 6, headers: [] };

const fakeSource = (data: WhoamiResponse) => ({
  load: vi.fn<WhoamiSource['load']>(() => Promise.resolve({ ok: true, data })),
});

const renderView = ({ locale = 'en', source }: { locale?: Locale; source: WhoamiSource }) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WhoamiView locale={locale} source={source} />
    </QueryClientProvider>,
  );
};

const valueOf = (term: string): string | null => {
  const dt = screen.getByText(term, { selector: 'dt' });
  return dt.nextElementSibling?.textContent ?? null;
};

describe('WhoamiView', () => {
  it('shows a loading state until the answer arrives', async () => {
    renderView({ source: fakeSource(ipv4) });

    expect(screen.getByRole('status').textContent).toBe('Loading how the server sees you…');
    expect(await screen.findByText('203.0.113.7')).toBeDefined();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the address, its version and the headers in the given order', async () => {
    renderView({ source: fakeSource(ipv4) });

    await screen.findByText('203.0.113.7');
    expect(valueOf('IP address')).toBe('203.0.113.7');
    expect(valueOf('Version')).toBe('IPv4');

    const table = screen.getByRole('table');
    const rows = within(table)
      .getAllByRole('row')
      .map((row) => Array.from(row.children, (cell) => cell.textContent));
    expect(rows).toEqual([
      ['Name', 'Value'],
      ['accept-language', 'sk-SK,sk;q=0.9,en;q=0.8'],
      ['user-agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X)'],
    ]);
  });

  it('shows an IPv6 client and a request without headers in Slovak', async () => {
    renderView({ locale: 'sk', source: fakeSource(ipv6) });

    await screen.findByText('2001:db8::1');
    expect(valueOf('Verzia')).toBe('IPv6');
    expect(screen.getByRole('region', { name: 'Hlavičky požiadavky' })).toBeDefined();
    expect(screen.getByText('Server nedostal žiadne iné hlavičky.')).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows why loading failed and loads again on retry', async () => {
    const source = fakeSource(ipv4);
    source.load.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'network', cause: new TypeError('Failed to fetch') },
    });
    renderView({ source });

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
    expect(screen.queryByRole('table')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('203.0.113.7')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(source.load).toHaveBeenCalledTimes(2);
  });
});

describe('createWhoamiSource', () => {
  it('reads the answer from the whoami endpoint', async () => {
    const fetch = vi.fn<FetchLike>(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify(ipv4)),
      }),
    );
    const source = createWhoamiSource({
      api: createApiClient({ baseUrl: '', auth: cookieAuth, fetch }),
    });

    expect(await source.load()).toEqual({ ok: true, data: ipv4 });
    expect(fetch).toHaveBeenCalledWith(
      '/api/tools/whoami',
      expect.objectContaining({ method: 'GET' }),
    );
  });
});
