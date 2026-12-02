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
import { SessionsSection } from './sessions-section.tsx';

afterEach(cleanup);

const laptop: Session = {
  id: sessionIdSchema.parse('0b9e7c1e-3f5a-4d8e-9c2b-1a2b3c4d5e6f'),
  scope: 'full',
  clientKind: 'web',
  createdAt: '2026-11-30T10:00:00.000Z',
  lastSeenAt: '2026-12-02T08:15:00.000Z',
  expiresAt: '2027-01-01T08:15:00.000Z',
  userAgent: 'Firefox on a laptop',
  ip: '192.0.2.1',
  current: true,
};

const phone: Session = {
  ...laptop,
  id: sessionIdSchema.parse('5d2f8a90-7b1c-4e3d-8f6a-9b0c1d2e3f40'),
  createdAt: '2026-12-01T09:00:00.000Z',
  lastSeenAt: '2026-12-01T23:30:00.000Z',
  userAgent: 'Safari on a phone',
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

const row = ({ userAgent }: Session) => screen.findByRole('listitem', { name: userAgent });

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

  it('names a session without a user agent', async () => {
    renderSection({ management: fakeManagement([laptop, { ...phone, userAgent: '' }]) });

    expect(await screen.findByRole('listitem', { name: 'Unknown device' })).toBeDefined();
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
      expect(screen.queryByRole('listitem', { name: phone.userAgent })).toBeNull();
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
      expect(screen.queryByRole('listitem', { name: phone.userAgent })).toBeNull();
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
