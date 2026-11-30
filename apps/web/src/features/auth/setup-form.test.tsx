// @vitest-environment jsdom
import type { SetupVerifyResponse } from '@projectu/core-schemas';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthFlows, FlowResult } from './auth-flows.ts';
import { SetupForm } from './setup-form.tsx';

const replace = vi.fn<(href: string) => void>();

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

afterEach(() => {
  cleanup();
  replace.mockReset();
});

const recoveryCodes = Array.from(
  { length: 10 },
  (_, index) => `${String.fromCharCode(65 + index).repeat(4)}-2345-6723-4567`,
);

const succeeded: FlowResult<SetupVerifyResponse> = { ok: true, data: { recoveryCodes } };

const fillIn = ({ token, nickname }: { token: string; nickname: string }) => {
  fireEvent.change(screen.getByLabelText('Setup token'), { target: { value: token } });
  fireEvent.change(screen.getByLabelText('Passkey name'), { target: { value: nickname } });
};

const submitButton = () => screen.getByRole('button', { name: /Create passkey|Waiting/ });

describe('SetupForm', () => {
  it.each([
    {
      case: 'empty fields',
      token: '',
      nickname: '',
      messages: ['Enter the setup token.', 'Enter a name for the passkey.'],
    },
    {
      case: 'a blank name',
      token: 'token',
      nickname: '   ',
      messages: ['Enter a name for the passkey.'],
    },
    {
      case: 'a too long name',
      token: 'token',
      nickname: 'n'.repeat(61),
      messages: ['At most 60 characters.'],
    },
    {
      case: 'a too long token',
      token: 't'.repeat(257),
      nickname: 'iPhone',
      messages: ['At most 256 characters.'],
    },
  ])('rejects $case without starting the setup', ({ token, nickname, messages }) => {
    const setup = vi.fn<AuthFlows['setup']>();
    render(<SetupForm locale="en" setup={setup} />);

    fillIn({ token, nickname });
    fireEvent.click(submitButton());

    for (const message of messages) {
      expect(screen.getByText(message)).toBeDefined();
    }
    const invalid = screen
      .getAllByRole('textbox')
      .filter((input) => input.getAttribute('aria-invalid') === 'true');
    expect(invalid).toHaveLength(messages.length);
    expect(setup).not.toHaveBeenCalled();
  });

  it('shows the validation messages in Slovak', () => {
    render(<SetupForm locale="sk" setup={vi.fn<AuthFlows['setup']>()} />);

    fireEvent.change(screen.getByLabelText('Názov passkey'), { target: { value: 'n'.repeat(61) } });
    fireEvent.click(screen.getByRole('button', { name: 'Vytvoriť passkey' }));

    expect(screen.getByText('Zadaj token na nastavenie.')).toBeDefined();
    expect(screen.getByText('Najviac 60 znakov.')).toBeDefined();
  });

  it.each([
    {
      code: 'invalid-setup-token',
      status: 401,
      text: 'The setup token is invalid or has expired.',
    },
    {
      code: 'setup-unavailable',
      status: 404,
      text: 'Setup is not available. If you already have a passkey, sign in.',
    },
  ])('shows the text of $code and stays on the form', async ({ code, status, text }) => {
    render(
      <SetupForm
        locale="en"
        setup={() =>
          Promise.resolve({ ok: false, error: { kind: 'api', status, code, message: code } })
        }
      />,
    );

    fillIn({ token: 'token', nickname: 'iPhone' });
    fireEvent.click(submitButton());

    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(submitButton().hasAttribute('disabled')).toBe(false);
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('disables the button while the setup is pending', async () => {
    const { promise, resolve } = Promise.withResolvers<FlowResult<SetupVerifyResponse>>();
    render(<SetupForm locale="en" setup={() => promise} />);

    fillIn({ token: 'token', nickname: 'iPhone' });
    fireEvent.click(submitButton());

    expect(submitButton().hasAttribute('disabled')).toBe(true);
    expect(submitButton().textContent).toBe('Waiting for the passkey…');

    resolve({ ok: false, error: { kind: 'ceremony', reason: 'cancelled', cause: undefined } });

    await screen.findByRole('alert');
    expect(submitButton().hasAttribute('disabled')).toBe(false);
  });

  it('shows the recovery codes after a successful setup, then goes home', async () => {
    const setup = vi.fn<AuthFlows['setup']>(() => Promise.resolve(succeeded));
    render(<SetupForm locale="en" setup={setup} />);

    fillIn({ token: 'reset-token', nickname: '  iPhone  ' });
    fireEvent.click(submitButton());

    expect(await screen.findByRole('heading', { name: 'Recovery codes' })).toBeDefined();
    expect(setup).toHaveBeenCalledWith({ setupToken: 'reset-token', nickname: 'iPhone' });
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(recoveryCodes);
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Download (.txt)' })).toBeDefined();

    fireEvent.click(screen.getByRole('checkbox', { name: 'I have saved the codes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith('/');
    });
  });
});
