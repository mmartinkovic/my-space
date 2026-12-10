// @vitest-environment jsdom
import { cookieAuth, createApiClient, type FetchLike } from '@projectu/core-api-client';
import { formatDateTime } from '@projectu/core-i18n';
import {
  dataSources,
  type BackupRun,
  type DataSource,
  type DataSourceHealth,
  type Locale,
  type SystemSummaryResponse,
} from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSystemSummarySource, type SystemSummarySource } from './system-summary.ts';
import { SystemSummaryView } from './system-summary-view.tsx';

afterEach(cleanup);

const timeZone = 'Europe/Bratislava';

const healthy: DataSourceHealth = {
  source: 'open_meteo',
  lastSuccessAt: '2026-12-10T06:00:00.000Z',
  lastFailureAt: '2026-12-08T12:00:00.000Z',
  lastError: 'HTTP 503 from api.open-meteo.com',
  consecutiveFailures: 0,
};

const failing: DataSourceHealth = {
  source: 'football_data',
  lastSuccessAt: null,
  lastFailureAt: '2026-12-10T07:15:00.000Z',
  lastError: 'HTTP 429 rate limit',
  consecutiveFailures: 3,
};

const backup: BackupRun = {
  startedAt: '2026-12-10T02:00:00.000Z',
  finishedAt: '2026-12-10T02:01:30.000Z',
  succeeded: true,
  sizeBytes: 12_345_678,
  message: null,
};

const summary: SystemSummaryResponse = {
  dataSources: [healthy, failing],
  failedJobs: {
    total: 1,
    recent: [
      {
        id: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
        name: 'system.heartbeat',
        error: 'connect ECONNREFUSED 127.0.0.1:5432',
        failedAt: '2026-12-09T18:45:00.000Z',
      },
    ],
  },
  lastBackup: backup,
  appVersion: '9448f56c0ffee0123456789abcdef0123456789a',
  databaseSizeBytes: 8_400_000,
};

const empty: SystemSummaryResponse = {
  dataSources: [],
  failedJobs: { total: 0, recent: [] },
  lastBackup: null,
  appVersion: null,
  databaseSizeBytes: 900,
};

const fakeSource = (data: SystemSummaryResponse) => ({
  load: vi.fn<SystemSummarySource['load']>(() => Promise.resolve({ ok: true, data })),
});

const renderView = ({
  locale = 'en',
  source,
}: {
  locale?: Locale;
  source: SystemSummarySource;
}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SystemSummaryView locale={locale} source={source} />
    </QueryClientProvider>,
  );
};

const section = async (name: string) => screen.findByRole('region', { name });

const rowOf = async (sourceName: string) => {
  const heading = await screen.findByRole('heading', { name: sourceName, level: 3 });
  const row = heading.closest('li');
  if (row === null) throw new Error(`No row for ${sourceName}`);
  return row;
};

const at = (instant: string, locale: Locale = 'en') =>
  formatDateTime({ instant: new Date(instant), locale, timeZone });

describe('SystemSummaryView', () => {
  it('shows a loading state until the summary arrives', async () => {
    renderView({ source: fakeSource(summary) });

    expect(screen.getByRole('status').textContent).toBe('Loading the server status…');
    expect(await section('Data sources')).toBeDefined();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('highlights a failing source and keeps a healthy one calm', async () => {
    renderView({ source: fakeSource(summary) });

    const failingRow = await rowOf('football-data.org');
    const failingStatus = within(failingRow).getByText('Failing · 3 failures in a row');
    expect(failingStatus.className).toContain('text-accent');
    expect(failingRow.textContent).toContain('Last successNever');
    expect(failingRow.textContent).toContain(`Last failure${at(failing.lastFailureAt ?? '')}`);
    expect(failingRow.textContent).toContain('Last errorHTTP 429 rate limit');

    const healthyRow = await rowOf('Open-Meteo');
    const healthyStatus = within(healthyRow).getByText('Healthy');
    expect(healthyStatus.className).toContain('text-success');
    expect(healthyStatus.className).not.toContain('text-accent');
    expect(healthyRow.textContent).toContain(`Last success${at(healthy.lastSuccessAt ?? '')}`);
  });

  it.each([
    { count: 1, sk: 'Zlyháva · 1 zlyhanie za sebou', en: 'Failing · 1 failure in a row' },
    { count: 3, sk: 'Zlyháva · 3 zlyhania za sebou', en: 'Failing · 3 failures in a row' },
    { count: 12, sk: 'Zlyháva · 12 zlyhaní za sebou', en: 'Failing · 12 failures in a row' },
  ])('counts $count failures in a row in both languages', async ({ count, sk, en }) => {
    const data = { ...summary, dataSources: [{ ...failing, consecutiveFailures: count }] };
    renderView({ locale: 'sk', source: fakeSource(data) });
    expect(await screen.findByText(sk)).toBeDefined();
    cleanup();

    renderView({ locale: 'en', source: fakeSource(data) });
    expect(await screen.findByText(en)).toBeDefined();
  });

  it.each(['sk', 'en'] as const)('names every data source in %s', async (locale) => {
    const names: Readonly<Record<DataSource, string>> = {
      open_meteo: 'Open-Meteo',
      football_data: 'football-data.org',
      jolpica: 'Jolpica F1',
      openf1: 'OpenF1',
      telegram: 'Telegram',
      web_push: 'Web Push',
    };
    const all = dataSources.map((source): DataSourceHealth => ({ ...healthy, source }));
    renderView({ locale, source: fakeSource({ ...summary, dataSources: all }) });

    const rows = await screen.findAllByRole('heading', { level: 3 });
    expect(rows.map((row) => row.textContent)).toEqual(dataSources.map((source) => names[source]));
  });

  it.each([
    {
      locale: 'en',
      texts: [
        'The server has not called any source yet.',
        'No job failed in the last 7 days.',
        'The backup script has not reported a run yet.',
        'Unknown (local run)',
        '900 bytes',
      ],
    },
    {
      locale: 'sk',
      texts: [
        'Server zatiaľ nevolal žiadny zdroj.',
        'Za posledných 7 dní nezlyhala žiadna úloha.',
        'Zálohovací skript zatiaľ nenahlásil žiadny beh.',
        'Neznáma (lokálny beh)',
        '900 bajtov',
      ],
    },
  ] as const)('shows the empty states in $locale', async ({ locale, texts }) => {
    renderView({ locale, source: fakeSource(empty) });

    for (const text of texts) {
      expect(await screen.findByText(text)).toBeDefined();
    }
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('lists the failed jobs with their error and time', async () => {
    renderView({ source: fakeSource(summary) });

    const jobs = await section('Failed jobs');
    const { textContent } = within(jobs).getByRole('listitem');
    expect(textContent).toContain('system.heartbeat');
    expect(textContent).toContain('connect ECONNREFUSED 127.0.0.1:5432');
    expect(textContent).toContain(at('2026-12-09T18:45:00.000Z'));
    expect(within(jobs).queryByText(/Showing the newest/)).toBeNull();
  });

  it('says how many failed jobs are not listed and names a job without an error', async () => {
    const [job] = summary.failedJobs.recent;
    if (job === undefined) throw new Error('fixture has a job');
    const data = { ...summary, failedJobs: { total: 1_234, recent: [{ ...job, error: null }] } };
    renderView({ source: fakeSource(data) });

    const jobs = await section('Failed jobs');
    expect(within(jobs).getByText('No error message')).toBeDefined();
    expect(within(jobs).getByText('Showing the newest 1 of 1,234.')).toBeDefined();
  });

  it.each([
    { run: backup, status: 'Succeeded', color: 'text-success' },
    {
      run: { ...backup, succeeded: false, sizeBytes: null, message: 'rclone: 403 Forbidden' },
      status: 'Failed',
      color: 'text-accent',
    },
    {
      run: { ...backup, finishedAt: null, succeeded: null, sizeBytes: null },
      status: 'Running',
      color: 'text-muted',
    },
  ])('shows a backup that is $status', async ({ run, status, color }) => {
    renderView({ source: fakeSource({ ...summary, lastBackup: run }) });

    const backupSection = await section('Backup');
    expect(within(backupSection).getByText(status).className).toContain(color);
    const { textContent } = backupSection;
    expect(textContent).toContain(`Started${at(run.startedAt)}`);
    if (run.finishedAt === null) {
      expect(textContent).not.toContain('Finished');
    } else {
      expect(textContent).toContain(`Finished${at(run.finishedAt)}`);
    }
    expect(textContent.includes('Size12.3 MB')).toBe(run.sizeBytes !== null);
    expect(textContent.includes(`Message${run.message ?? ''}`)).toBe(run.message !== null);
  });

  it('shows the short commit and the database size', async () => {
    renderView({ locale: 'sk', source: fakeSource(summary) });

    const server = await section('Server');
    const version = within(server).getByText('9448f56');
    expect(version.getAttribute('title')).toBe(summary.appVersion);
    expect(server.textContent).toContain('Veľkosť databázy8,4 MB');
  });

  it('shows why the summary could not be loaded', async () => {
    const source = fakeSource(summary);
    source.load.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'network', cause: new TypeError('Failed to fetch') },
    });
    renderView({ source });

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
    expect(screen.queryByRole('region')).toBeNull();
  });
});

describe('createSystemSummarySource', () => {
  it('reads the summary from the system endpoint', async () => {
    const fetch = vi.fn<FetchLike>(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify(empty)),
      }),
    );
    const source = createSystemSummarySource({
      api: createApiClient({ baseUrl: '', auth: cookieAuth, fetch }),
    });

    expect(await source.load()).toEqual({ ok: true, data: empty });
    expect(fetch).toHaveBeenCalledWith(
      '/api/system/summary',
      expect.objectContaining({ method: 'GET' }),
    );
  });
});
