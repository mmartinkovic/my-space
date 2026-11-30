// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FlowResult } from './auth-flows.ts';
import { LoginForm } from './login-form.tsx';

const replace = vi.fn<(href: string) => void>();

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

afterEach(() => {
  cleanup();
  replace.mockReset();
});

const signInButton = () => screen.getByRole('button');

describe('LoginForm', () => {
  it('goes home after a successful login', async () => {
    const login = vi.fn(() =>
      Promise.resolve<FlowResult<undefined>>({ ok: true, data: undefined }),
    );
    render(<LoginForm locale="en" login={login} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith('/');
    });
    expect(login).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    {
      case: 'a cancelled ceremony',
      locale: 'sk',
      result: { ok: false, error: { kind: 'ceremony', reason: 'cancelled', cause: undefined } },
      text: 'Overenie passkey bolo zrušené alebo mu vypršal čas. Skús to znova.',
    },
    {
      case: 'an API error',
      locale: 'en',
      result: {
        ok: false,
        error: {
          kind: 'api',
          status: 400,
          code: 'unknown-passkey',
          message: 'Unknown passkey',
        },
      },
      text: 'This passkey is not registered here.',
    },
  ] as const)('shows the text of $case and stays on the page', async ({ locale, result, text }) => {
    render(<LoginForm locale={locale} login={() => Promise.resolve(result)} />);

    fireEvent.click(signInButton());

    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(signInButton().hasAttribute('disabled')).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it('disables the button while the login is pending', async () => {
    const { promise, resolve } = Promise.withResolvers<FlowResult<undefined>>();
    render(<LoginForm locale="en" login={() => promise} />);

    fireEvent.click(signInButton());

    expect(signInButton().hasAttribute('disabled')).toBe(true);
    expect(signInButton().textContent).toBe('Waiting for the passkey…');

    resolve({ ok: false, error: { kind: 'network', cause: new TypeError('Failed to fetch') } });

    await screen.findByRole('alert');
    expect(signInButton().hasAttribute('disabled')).toBe(false);
    expect(signInButton().textContent).toBe('Sign in with a passkey');
  });

  it('links to the recovery page', () => {
    render(<LoginForm locale="sk" />);

    const link = screen.getByRole('link', { name: 'Nemáš prístup k passkey? Použi kód na obnovu' });
    expect(link.getAttribute('href')).toBe('/recovery');
  });
});
