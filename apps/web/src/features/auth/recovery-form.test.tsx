// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthFlows, FlowResult } from './auth-flows.ts';
import { RecoveryForm } from './recovery-form.tsx';

const replace = vi.fn<(href: string) => void>();

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

afterEach(() => {
  cleanup();
  replace.mockReset();
});

const succeeded: FlowResult<undefined> = { ok: true, data: undefined };

const apiFailure = (status: number, code: string): FlowResult<undefined> => ({
  ok: false,
  error: { kind: 'api', status, code, message: code },
});

const enterCode = (code: string) => {
  fireEvent.change(screen.getByLabelText('Recovery code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
};

const createPasskey = (nickname: string) => {
  fireEvent.change(screen.getByLabelText('Passkey name'), { target: { value: nickname } });
  fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));
};

describe('RecoveryForm', () => {
  it.each([
    { case: 'an empty code', code: '' },
    { case: 'a blank code', code: '   ' },
  ])('rejects $case without calling the API', ({ code }) => {
    const recover = vi.fn<AuthFlows['recover']>();
    render(<RecoveryForm locale="en" recover={recover} />);

    enterCode(code);

    expect(screen.getByText('Enter a recovery code.')).toBeDefined();
    expect(screen.getByLabelText('Recovery code').getAttribute('aria-invalid')).toBe('true');
    expect(recover).not.toHaveBeenCalled();
  });

  it('rejects an empty code in Slovak', () => {
    render(<RecoveryForm locale="sk" recover={vi.fn<AuthFlows['recover']>()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pokračovať' }));

    expect(screen.getByText('Zadaj kód na obnovu.')).toBeDefined();
  });

  it('shows the text of an invalid code and stays on step 1', async () => {
    render(
      <RecoveryForm
        locale="en"
        recover={() => Promise.resolve(apiFailure(400, 'invalid-recovery-code'))}
      />,
    );

    enterCode('AAAA-BBBB-CCCC-DDDD');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The recovery code is invalid or has already been used.',
    );
    expect(screen.getByLabelText('Recovery code')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(false);
  });

  it('disables the button while the code is checked', async () => {
    const { promise, resolve } = Promise.withResolvers<FlowResult<undefined>>();
    render(<RecoveryForm locale="en" recover={() => promise} />);

    enterCode('AAAA-BBBB-CCCC-DDDD');

    const button = screen.getByRole('button', { name: 'Checking the code…' });
    expect(button.hasAttribute('disabled')).toBe(true);

    resolve(apiFailure(429, 'rate-limited'));

    await screen.findByRole('alert');
    expect(button.hasAttribute('disabled')).toBe(false);
  });

  it('registers a new passkey after a valid code and goes home', async () => {
    const recover = vi.fn<AuthFlows['recover']>(() => Promise.resolve(succeeded));
    const registerRecoveryPasskey = vi.fn<AuthFlows['registerRecoveryPasskey']>(() =>
      Promise.resolve(succeeded),
    );
    render(
      <RecoveryForm
        locale="en"
        recover={recover}
        registerRecoveryPasskey={registerRecoveryPasskey}
      />,
    );

    enterCode(' aaaa bbbb cccc dddd ');
    expect(await screen.findByLabelText('Passkey name')).toBeDefined();
    expect(recover).toHaveBeenCalledWith('aaaa bbbb cccc dddd');

    createPasskey('  New phone  ');

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith('/');
    });
    expect(registerRecoveryPasskey).toHaveBeenCalledWith('New phone');
  });

  it('validates the passkey name on step 2', async () => {
    const registerRecoveryPasskey = vi.fn<AuthFlows['registerRecoveryPasskey']>();
    render(
      <RecoveryForm
        locale="en"
        recover={() => Promise.resolve(succeeded)}
        registerRecoveryPasskey={registerRecoveryPasskey}
      />,
    );
    enterCode('AAAA-BBBB-CCCC-DDDD');
    await screen.findByLabelText('Passkey name');

    createPasskey('n'.repeat(61));

    expect(screen.getByText('At most 60 characters.')).toBeDefined();
    expect(registerRecoveryPasskey).not.toHaveBeenCalled();
  });

  it('stays on step 2 when the passkey prompt is cancelled', async () => {
    render(
      <RecoveryForm
        locale="en"
        recover={() => Promise.resolve(succeeded)}
        registerRecoveryPasskey={() =>
          Promise.resolve({
            ok: false,
            error: { kind: 'ceremony', reason: 'cancelled', cause: undefined },
          })
        }
      />,
    );
    enterCode('AAAA-BBBB-CCCC-DDDD');
    await screen.findByLabelText('Passkey name');

    createPasskey('New phone');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The passkey prompt was cancelled or timed out. Try again.',
    );
    expect(screen.getByLabelText('Passkey name')).toBeDefined();
    expect(replace).not.toHaveBeenCalled();
  });

  it('returns to step 1 with its text when the recovery session has expired', async () => {
    render(
      <RecoveryForm
        locale="en"
        recover={() => Promise.resolve(succeeded)}
        registerRecoveryPasskey={() => Promise.resolve(apiFailure(401, 'unauthorized'))}
      />,
    );
    enterCode('AAAA-BBBB-CCCC-DDDD');
    await screen.findByLabelText('Passkey name');

    createPasskey('New phone');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your sign-in has expired. Start again.',
    );
    expect(screen.getByLabelText('Recovery code').getAttribute('value')).toBe('');
    expect(screen.queryByLabelText('Passkey name')).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });
});
