// @vitest-environment jsdom
import type { ApiResult } from '@projectu/core-api-client';
import type { Locale, RecoveryCodeStatusResponse } from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthFlows, RecoveryCodeManagement } from './auth-flows.ts';
import { RecoveryCodesSection } from './recovery-codes-section.tsx';

afterEach(cleanup);

const newCodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map(
  (letter) => `ABCD-EFGH-IJKL-MNO${letter}`,
);

const apiFailure = (status: number, code: string): ApiResult<never> => ({
  ok: false,
  error: { kind: 'api', status, code, message: code },
});

/** A fake recovery code API that counts 10 unused codes after a regeneration. */
const fakeManagement = (initial: number) => {
  let remaining = initial;
  const status = vi.fn<RecoveryCodeManagement['status']>(() =>
    Promise.resolve<ApiResult<RecoveryCodeStatusResponse>>({ ok: true, data: { remaining } }),
  );
  const regenerate = vi.fn<RecoveryCodeManagement['regenerate']>(() => {
    remaining = newCodes.length;
    return Promise.resolve({ ok: true, data: { recoveryCodes: newCodes } });
  });
  return { status, regenerate };
};

const renderSection = ({
  locale = 'en',
  management,
  stepUp = vi.fn<AuthFlows['stepUp']>(),
}: {
  locale?: Locale;
  management: RecoveryCodeManagement;
  stepUp?: AuthFlows['stepUp'];
}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RecoveryCodesSection locale={locale} management={management} stepUp={stepUp} />
    </QueryClientProvider>,
  );
};

const confirmRegeneration = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Generate new codes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Replace codes' }));
};

const shownCodes = async () =>
  within(await screen.findByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('RecoveryCodesSection', () => {
  it.each([
    { locale: 'en', remaining: 8, text: '8 unused codes left.' },
    { locale: 'en', remaining: 1, text: '1 unused code left.' },
    { locale: 'en', remaining: 0, text: 'No unused codes left. Generate new ones.' },
    { locale: 'sk', remaining: 10, text: 'Zostáva 10 nepoužitých kódov.' },
    { locale: 'sk', remaining: 3, text: 'Zostávajú 3 nepoužité kódy.' },
    { locale: 'sk', remaining: 1, text: 'Zostáva 1 nepoužitý kód.' },
    { locale: 'sk', remaining: 0, text: 'Nezostáva žiadny nepoužitý kód. Vygeneruj si nové.' },
  ] as const)('shows $remaining codes left in $locale', async ({ locale, remaining, text }) => {
    renderSection({ locale, management: fakeManagement(remaining) });

    expect(await screen.findByText(text)).toBeDefined();
  });

  it('shows the new codes once and the refreshed count after they are saved', async () => {
    const management = fakeManagement(2);
    renderSection({ management });
    await screen.findByText('2 unused codes left.');

    confirmRegeneration();

    expect(await shownCodes()).toEqual(newCodes);
    fireEvent.click(screen.getByRole('checkbox', { name: 'I have saved the codes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('10 unused codes left.')).toBeDefined();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('button', { name: 'Generate new codes' })).toBeDefined();
    expect(management.regenerate).toHaveBeenCalledOnce();
    expect(management.status).toHaveBeenCalledTimes(2);
  });

  it('shows the new codes even while the count refresh hangs', async () => {
    const management = fakeManagement(2);
    renderSection({ management });
    await screen.findByText('2 unused codes left.');
    management.status.mockReturnValueOnce(new Promise(() => undefined));

    confirmRegeneration();

    expect(await shownCodes()).toEqual(newCodes);
  });

  it('keeps the codes until the owner confirms the replacement', async () => {
    const management = fakeManagement(2);
    renderSection({ management });
    await screen.findByText('2 unused codes left.');

    fireEvent.click(screen.getByRole('button', { name: 'Generate new codes' }));
    expect(
      screen.getByText('Generate new codes? All earlier codes stop working immediately.'),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: 'Generate new codes' })).toBeDefined();
    expect(management.regenerate).not.toHaveBeenCalled();
  });

  it('asks for a step-up before generating when the API requires one', async () => {
    const management = fakeManagement(2);
    management.regenerate.mockResolvedValueOnce(apiFailure(403, 'step-up-required'));
    const stepUp = vi.fn<AuthFlows['stepUp']>().mockResolvedValueOnce({
      ok: true,
      data: { elevatedUntil: '2026-12-02T12:10:00.000Z' },
    });
    renderSection({ management, stepUp });

    confirmRegeneration();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));

    expect(await shownCodes()).toEqual(newCodes);
    expect(stepUp).toHaveBeenCalledOnce();
    expect(management.regenerate).toHaveBeenCalledTimes(2);
  });

  it('generates nothing when the owner cancels the step-up', async () => {
    const management = fakeManagement(2);
    management.regenerate.mockResolvedValueOnce(apiFailure(403, 'step-up-required'));
    const stepUp = vi.fn<AuthFlows['stepUp']>();
    renderSection({ management, stepUp });

    confirmRegeneration();
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(stepUp).not.toHaveBeenCalled();
    expect(management.regenerate).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows why generating failed', async () => {
    const management = fakeManagement(2);
    management.regenerate.mockResolvedValueOnce(apiFailure(429, 'rate-limited'));
    renderSection({ management });

    confirmRegeneration();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many attempts. Wait a moment and try again.',
    );
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows why the count could not be loaded', async () => {
    const management = fakeManagement(2);
    management.status.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'network', cause: new TypeError('Failed to fetch') },
    });
    renderSection({ management });

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
  });
});
