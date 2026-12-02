// @vitest-environment jsdom
import type { ApiResult } from '@projectu/core-api-client';
import { formatDateTime } from '@projectu/core-i18n';
import {
  authEventIdSchema,
  authEventKinds,
  sessionIdSchema,
  type AuthEvent,
  type AuthEventKind,
  type AuthEventListResponse,
  type Locale,
  type Session,
} from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthEventsSection } from './auth-events-section.tsx';
import type { AuthEventLog, AuthFlows, SessionManagement } from './auth-flows.ts';
import { SessionsSection } from './sessions-section.tsx';

afterEach(cleanup);

const eventId = (index: number) =>
  authEventIdSchema.parse(`0b9e7c1e-3f5a-4d8e-9c2b-${String(index).padStart(12, '0')}`);

const login: AuthEvent = {
  id: eventId(1),
  kind: 'login_succeeded',
  createdAt: '2026-12-01T23:30:00.000Z',
  ip: '192.0.2.1',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
  passkeyNickname: 'Laptop',
};

const listOf = (events: AuthEvent[]): ApiResult<AuthEventListResponse> => ({
  ok: true,
  data: { events },
});

const fakeLog = (events: AuthEvent[]) => ({
  list: vi.fn<AuthEventLog['list']>(() => Promise.resolve(listOf(events))),
});

const renderWithQueries = (children: ReactNode) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>);
};

const renderSection = ({ locale = 'en', log }: { locale?: Locale; log: AuthEventLog }) => {
  renderWithQueries(<AuthEventsSection locale={locale} log={log} />);
};

const kindTexts: Readonly<Record<AuthEventKind, Readonly<Record<Locale, string>>>> = {
  setup_completed: { sk: 'Prvé nastavenie dokončené', en: 'First setup completed' },
  login_succeeded: { sk: 'Prihlásenie cez passkey', en: 'Signed in with a passkey' },
  login_failed: { sk: 'Neúspešný pokus o prihlásenie', en: 'Failed sign-in attempt' },
  passkey_added: { sk: 'Passkey pridaný', en: 'Passkey added' },
  passkey_removed: { sk: 'Passkey odstránený', en: 'Passkey removed' },
  recovery_code_used: { sk: 'Použitý kód na obnovu', en: 'Recovery code used' },
  recovery_codes_regenerated: {
    sk: 'Vygenerované nové kódy na obnovu',
    en: 'New recovery codes generated',
  },
  session_revoked: { sk: 'Prihlásenie ukončené', en: 'Session ended' },
  ical_token_rotated: {
    sk: 'Odkaz na odber kalendára zmenený',
    en: 'Calendar subscription link changed',
  },
  auth_reset: {
    sk: 'Prístup resetovaný priamo na serveri',
    en: 'Access reset directly on the server',
  },
};

describe('AuthEventsSection', () => {
  it.each([
    { locale: 'en', title: 'Recent events' },
    { locale: 'sk', title: 'Posledné udalosti' },
  ] as const)('has a text for every kind of event in $locale', async ({ locale, title }) => {
    const events = authEventKinds.map((kind, index): AuthEvent => ({
      ...login,
      id: eventId(index),
      kind,
      passkeyNickname: null,
    }));
    renderSection({ locale, log: fakeLog(events) });

    expect(screen.getByRole('heading', { name: title })).toBeDefined();
    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((row) => row.firstElementChild?.textContent)).toEqual(
      authEventKinds.map((kind) => kindTexts[kind][locale]),
    );
  });

  it('shows the events newest first, as the server sends them', async () => {
    const older: AuthEvent = {
      ...login,
      id: eventId(2),
      kind: 'passkey_added',
      createdAt: '2026-11-30T10:00:00.000Z',
      passkeyNickname: 'iPhone',
    };
    renderSection({ log: fakeLog([login, older]) });

    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((row) => row.firstElementChild?.textContent)).toEqual([
      'Signed in with a passkey · Laptop',
      'Passkey added · iPhone',
    ]);
  });

  it.each([
    { locale: 'en', origin: 'Firefox · Windows · IP address 192.0.2.1' },
    { locale: 'sk', origin: 'Firefox · Windows · IP adresa 192.0.2.1' },
  ] as const)(
    'shows the Bratislava time, device and address in $locale',
    async ({ locale, origin }) => {
      renderSection({ locale, log: fakeLog([login]) });

      const { textContent } = await screen.findByRole('listitem');
      expect(textContent).toContain(
        formatDateTime({
          instant: new Date(login.createdAt),
          locale,
          timeZone: 'Europe/Bratislava',
        }),
      );
      expect(textContent).toContain(origin);
    },
  );

  it('names a request without a user agent', async () => {
    renderSection({ log: fakeLog([{ ...login, userAgent: null }]) });

    expect((await screen.findByRole('listitem')).textContent).toContain(
      'Unknown device · IP address 192.0.2.1',
    );
  });

  it('shows no device or address for an event raised on the server', async () => {
    const reset: AuthEvent = {
      ...login,
      kind: 'auth_reset',
      ip: null,
      userAgent: null,
      passkeyNickname: null,
    };
    renderSection({ log: fakeLog([reset]) });

    const { textContent } = await screen.findByRole('listitem');
    expect(textContent).toContain('Access reset directly on the server');
    expect(textContent).not.toContain('Unknown device');
    expect(textContent).not.toContain('IP address');
  });

  it.each([
    { locale: 'en', empty: 'No events yet.' },
    { locale: 'sk', empty: 'Zatiaľ žiadne udalosti.' },
  ] as const)('says that there are no events in $locale', async ({ locale, empty }) => {
    renderSection({ locale, log: fakeLog([]) });

    expect(await screen.findByText(empty)).toBeDefined();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows why the events could not be loaded', async () => {
    const log = fakeLog([]);
    log.list.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'network', cause: new TypeError('Failed to fetch') },
    });
    renderSection({ log });

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
  });

  it('shows a change made in another section of the page', async () => {
    const session: Session = {
      id: sessionIdSchema.parse('5d2f8a90-7b1c-4e3d-8f6a-9b0c1d2e3f40'),
      scope: 'full',
      clientKind: 'web',
      createdAt: '2026-12-01T09:00:00.000Z',
      lastSeenAt: '2026-12-01T23:30:00.000Z',
      expiresAt: '2027-01-01T08:15:00.000Z',
      userAgent: 'curl/8.14.1',
      ip: '192.0.2.2',
      current: false,
    };
    const management: SessionManagement = {
      list: () => Promise.resolve({ ok: true, data: { sessions: [session] } }),
      revoke: () => Promise.resolve({ ok: true, data: undefined }),
    };
    const log = fakeLog([login]);
    renderWithQueries(
      <>
        <SessionsSection
          locale="en"
          management={management}
          stepUp={vi.fn<AuthFlows['stepUp']>()}
        />
        <AuthEventsSection locale="en" log={log} />
      </>,
    );
    const section = screen.getByRole('region', { name: 'Recent events' });
    await within(section).findByText('Signed in with a passkey · Laptop');
    const revoked: AuthEvent = {
      ...login,
      id: eventId(2),
      kind: 'session_revoked',
      passkeyNickname: null,
    };
    log.list.mockResolvedValue(listOf([revoked, login]));

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    fireEvent.click(screen.getByRole('button', { name: 'End session' }));

    await waitFor(() => {
      expect(within(section).getAllByRole('listitem')).toHaveLength(2);
    });
    expect(within(section).getByText('Session ended')).toBeDefined();
  });
});
