// @vitest-environment jsdom
import type { ApiResult } from '@projectu/core-api-client';
import type { Locale } from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SignOut } from './auth-flows.ts';
import { SignOutSection } from './sign-out-section.tsx';

const replace = vi.fn<(href: string) => void>();

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

afterEach(() => {
  cleanup();
  replace.mockReset();
});

const cachedKey = ['auth', 'sessions'];

const done = (): Promise<ApiResult<undefined>> => Promise.resolve({ ok: true, data: undefined });

const renderSection = ({ locale = 'en' }: { locale?: Locale } = {}) => {
  const here = vi.fn<SignOut['here']>(done);
  const everywhere = vi.fn<SignOut['everywhere']>(done);
  const queryClient = new QueryClient();
  queryClient.setQueryData(cachedKey, { sessions: [] });
  render(
    <QueryClientProvider client={queryClient}>
      <SignOutSection locale={locale} actions={{ here, everywhere }} />
    </QueryClientProvider>,
  );
  return { here, everywhere, queryClient };
};

const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};

describe('SignOutSection', () => {
  it.each([
    { locale: 'en', here: 'Sign out', everywhere: 'Sign out everywhere' },
    { locale: 'sk', here: 'Odhlásiť sa', everywhere: 'Odhlásiť sa všade' },
  ] as const)('offers both ways to sign out in $locale', ({ locale, here, everywhere }) => {
    renderSection({ locale });

    expect(screen.getByRole('button', { name: here })).toBeDefined();
    expect(screen.getByRole('button', { name: everywhere })).toBeDefined();
  });

  it('signs out, clears the cached data and goes to the login page', async () => {
    const { here, everywhere, queryClient } = renderSection();

    click('Sign out');

    await waitFor(() => {
      expect(replace).toHaveBeenCalledExactlyOnceWith('/login');
    });
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(here).toHaveBeenCalledOnce();
    expect(everywhere).not.toHaveBeenCalled();
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveProperty('disabled', true);
    }
  });

  it('signs out everywhere only after the confirmation', async () => {
    const { here, everywhere, queryClient } = renderSection();

    click('Sign out everywhere');
    expect(screen.getByText(/^Sign out on every device, including this one\?/)).toBeDefined();
    expect(everywhere).not.toHaveBeenCalled();
    click('Sign out on every device');

    await waitFor(() => {
      expect(replace).toHaveBeenCalledExactlyOnceWith('/login');
    });
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(everywhere).toHaveBeenCalledOnce();
    expect(here).not.toHaveBeenCalled();
  });

  it('stays signed in when the owner cancels the confirmation', () => {
    const { everywhere } = renderSection();

    click('Sign out everywhere');
    click('Cancel');

    expect(screen.getByRole('button', { name: 'Sign out everywhere' })).toBeDefined();
    expect(everywhere).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('shows why signing out failed, keeps the data and can be tried again', async () => {
    const { here, queryClient } = renderSection();
    here.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'network', cause: new TypeError('Failed to fetch') },
    });

    click('Sign out');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
    expect(replace).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(cachedKey)).toBeDefined();

    click('Sign out');

    await waitFor(() => {
      expect(replace).toHaveBeenCalledExactlyOnceWith('/login');
    });
  });

  it('shows why signing out everywhere failed until the owner cancels', async () => {
    const { everywhere, queryClient } = renderSection();
    everywhere.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'api', status: 429, code: 'rate-limited', message: 'rate-limited' },
    });

    click('Sign out everywhere');
    click('Sign out on every device');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many attempts. Wait a moment and try again.',
    );
    expect(replace).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(cachedKey)).toBeDefined();

    click('Cancel');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
