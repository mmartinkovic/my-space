// @vitest-environment jsdom
import type { ApiResult } from '@projectu/core-api-client';
import { formatDateTime } from '@projectu/core-i18n';
import {
  sessionIdSchema,
  type Locale,
  type Session,
  type SessionListResponse,
} from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthFlows, SessionManagement } from './auth-flows.ts';
import { deviceName } from './device-name.ts';
import { SessionsSection } from './sessions-section.tsx';

afterEach(cleanup);

const laptop: Session = {
  id: sessionIdSchema.parse('0b9e7c1e-3f5a-4d8e-9c2b-1a2b3c4d5e6f'),
  scope: 'full',
  clientKind: 'web',
  createdAt: '2026-11-30T10:00:00.000Z',
  lastSeenAt: '2026-12-02T08:15:00.000Z',
  expiresAt: '2027-01-01T08:15:00.000Z',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
  ip: '192.0.2.1',
  current: true,
};

const phone: Session = {
  ...laptop,
  id: sessionIdSchema.parse('5d2f8a90-7b1c-4e3d-8f6a-9b0c1d2e3f40'),
  createdAt: '2026-12-01T09:00:00.000Z',
  lastSeenAt: '2026-12-01T23:30:00.000Z',
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  ip: '2001:db8::1',
  current: false,
};

const apiFailure = (status: number, code: string): ApiResult<never> => ({
  ok: false,
  error: { kind: 'api', status, code, message: code },
});

/** A fake session API over an in-memory list, so a refreshed list shows each revocation. */
const fakeManagement = (initial: readonly Session[]) => {
  let active = [...initial];
  const list = vi.fn<SessionManagement['list']>(() =>
    Promise.resolve<ApiResult<SessionListResponse>>({ ok: true, data: { sessions: active } }),
  );
  const revoke = vi.fn<SessionManagement['revoke']>((id) => {
    active = active.filter((session) => session.id !== id);
    return Promise.resolve({ ok: true, data: undefined });
  });
  return { list, revoke };
};

const renderSection = ({
  locale = 'en',
  management,
  stepUp = vi.fn<AuthFlows['stepUp']>(),
}: {
  locale?: Locale;
  management: SessionManagement;
  stepUp?: AuthFlows['stepUp'];
}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SessionsSection locale={locale} management={management} stepUp={stepUp} />
    </QueryClientProvider>,
  );
};

const row = ({ userAgent }: Session) =>
  screen.findByRole('listitem', { name: deviceName(userAgent) });

const confirmRevocation = async (session: Session) => {
  const sessionRow = await row(session);
  fireEvent.click(within(sessionRow).getByRole('button', { name: 'Sign out' }));
  fireEvent.click(within(sessionRow).getByRole('button', { name: 'End session' }));
  return sessionRow;
};

const shownTime = (iso: string, locale: Locale) =>
  formatDateTime({ instant: new Date(iso), locale, timeZone: 'Europe/Bratislava' });

describe('SessionsSection', () => {
  it.each([
    {
      locale: 'en',
      title: 'Active sessions',
      signedIn: 'Signed in',
      lastSeen: 'Last active',
      ipAddress: 'IP address',
    },
    {
      locale: 'sk',
      title: 'Aktívne prihlásenia',
      signedIn: 'Prihlásené',
      lastSeen: 'Naposledy aktívne',
      ipAddress: 'IP adresa',
    },
  ] as const)(
    'lists each session with its times and address in $locale',
    async ({ locale, title, signedIn, lastSeen, ipAddress }) => {
      renderSection({ locale, management: fakeManagement([laptop, phone]) });

      expect(screen.getByRole('heading', { name: title })).toBeDefined();
      for (const session of [laptop, phone]) {
        const { textContent } = await row(session);
        expect(textContent).toContain(
          `${signedIn} ${shownTime(session.createdAt, locale)} · ${lastSeen} ${shownTime(session.lastSeenAt, locale)}`,
        );
        expect(textContent).toContain(`${ipAddress} ${session.ip}`);
      }
    },
  );

  it('marks the current session and offers to end only the others', async () => {
    renderSection({ management: fakeManagement([phone, laptop]) });

    const currentRow = await row(laptop);
    expect(within(currentRow).getByText('This session')).toBeDefined();
    expect(within(currentRow).queryByRole('button')).toBeNull();

    const otherRow = await row(phone);
    expect(within(otherRow).queryByText('This session')).toBeNull();
    expect(within(otherRow).getByRole('button', { name: 'Sign out' })).toBeDefined();
  });

  it('points out a session opened with a recovery code', async () => {
    const recovery: Session = { ...phone, scope: 'recovery' };
    renderSection({ management: fakeManagement([laptop, recovery]) });

    expect(within(await row(recovery)).getByText('Opened with a recovery code')).toBeDefined();
    expect(within(await row(laptop)).queryByText('Opened with a recovery code')).toBeNull();
  });

  it.each([
    { locale: 'en', label: 'Full browser identification' },
    { locale: 'sk', label: 'Úplná identifikácia prehliadača' },
  ] as const)(
    'names the device and keeps the full user agent available in $locale',
    async ({ locale, label }) => {
      renderSection({ locale, management: fakeManagement([laptop, phone]) });

      const phoneRow = await screen.findByRole('listitem', { name: 'Safari · iPhone' });
      const details = within(phoneRow).getByRole('group');
      expect(within(details).getByText(label)).toBeDefined();
      expect(within(details).getByText(phone.userAgent)).toBeDefined();
      expect(screen.getByRole('listitem', { name: 'Firefox · Windows' })).toBeDefined();
    },
  );

  it('shows an unrecognised user agent as recorded, without repeating it', async () => {
    renderSection({ management: fakeManagement([laptop, { ...phone, userAgent: 'curl/8.14.1' }]) });

    const unrecognisedRow = await screen.findByRole('listitem', { name: 'curl/8.14.1' });
    expect(within(unrecognisedRow).queryByRole('group')).toBeNull();
  });

  it('names a session without a user agent', async () => {
    renderSection({ management: fakeManagement([laptop, { ...phone, userAgent: '' }]) });

    const unknownRow = await screen.findByRole('listitem', { name: 'Unknown device' });
    expect(within(unknownRow).queryByRole('group')).toBeNull();
  });

  it('tells apart the buttons of sessions on equally named devices', async () => {
    const otherPhone: Session = {
      ...phone,
      id: sessionIdSchema.parse('7e4c1b2a-9d3f-4a5b-8c6d-2e1f0a9b8c7d'),
      createdAt: '2026-11-20T09:00:00.000Z',
    };
    renderSection({ management: fakeManagement([laptop, phone, otherPhone]) });

    for (const { createdAt, lastSeenAt } of [phone, otherPhone]) {
      const description = `Safari · iPhone Signed in ${shownTime(createdAt, 'en')} · Last active ${shownTime(lastSeenAt, 'en')}`;
      expect(await screen.findByRole('button', { name: 'Sign out', description })).toBeDefined();
    }
  });

  it('ends a session after the confirmation and refreshes the list', async () => {
    const management = fakeManagement([laptop, phone]);
    renderSection({ management });

    const phoneRow = await row(phone);
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Sign out' }));
    expect(phoneRow.textContent).toContain('End this session?');
    expect(management.revoke).not.toHaveBeenCalled();
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'End session' }));

    await waitFor(() => {
      expect(screen.queryByRole('listitem', { name: deviceName(phone.userAgent) })).toBeNull();
    });
    expect(management.revoke).toHaveBeenCalledExactlyOnceWith(phone.id);
    expect(management.list).toHaveBeenCalledTimes(2);
    expect(await row(laptop)).toBeDefined();
  });

  it('keeps the session when the owner cancels the confirmation', async () => {
    const management = fakeManagement([laptop, phone]);
    renderSection({ management });

    const phoneRow = await row(phone);
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Sign out' }));
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Cancel' }));

    expect(within(phoneRow).getByRole('button', { name: 'Sign out' })).toBeDefined();
    expect(management.revoke).not.toHaveBeenCalled();
  });

  it('asks for a step-up before ending a session when the API requires one', async () => {
    const management = fakeManagement([laptop, phone]);
    management.revoke.mockResolvedValueOnce(apiFailure(403, 'step-up-required'));
    const stepUp = vi.fn<AuthFlows['stepUp']>().mockResolvedValueOnce({
      ok: true,
      data: { elevatedUntil: '2026-12-02T12:10:00.000Z' },
    });
    renderSection({ management, stepUp });

    await confirmRevocation(phone);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));

    await waitFor(() => {
      expect(screen.queryByRole('listitem', { name: deviceName(phone.userAgent) })).toBeNull();
    });
    expect(stepUp).toHaveBeenCalledOnce();
    expect(management.revoke).toHaveBeenCalledTimes(2);
  });

  it('keeps the session when the owner cancels the step-up', async () => {
    const management = fakeManagement([laptop, phone]);
    management.revoke.mockResolvedValueOnce(apiFailure(403, 'step-up-required'));
    const stepUp = vi.fn<AuthFlows['stepUp']>();
    renderSection({ management, stepUp });

    const phoneRow = await confirmRevocation(phone);
    const dialog = await within(phoneRow).findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(stepUp).not.toHaveBeenCalled();
    expect(management.revoke).toHaveBeenCalledOnce();
    expect(within(phoneRow).queryByRole('alert')).toBeNull();
    expect(await row(phone)).toBeDefined();
  });

  it('shows why ending a session was refused and refreshes the list', async () => {
    const management = fakeManagement([laptop, phone]);
    management.revoke.mockResolvedValueOnce(apiFailure(429, 'rate-limited'));
    renderSection({ management });

    const phoneRow = await confirmRevocation(phone);

    expect((await within(phoneRow).findByRole('alert')).textContent).toBe(
      'Too many attempts. Wait a moment and try again.',
    );
    expect(management.list).toHaveBeenCalledTimes(2);
  });

  it('shows why the list could not be loaded', async () => {
    const management = fakeManagement([]);
    management.list.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'network', cause: new TypeError('Failed to fetch') },
    });
    renderSection({ management });

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
  });
});
