// @vitest-environment jsdom
import type { ApiResult } from '@projectu/core-api-client';
import { formatDate, formatDateTime } from '@projectu/core-i18n';
import {
  passkeyIdSchema,
  type Locale,
  type Passkey,
  type PasskeyListResponse,
  type StepUpResponse,
} from '@projectu/core-schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthFlows, FlowResult, PasskeyManagement } from './auth-flows.ts';
import { PasskeysSection } from './passkeys-section.tsx';

afterEach(cleanup);

const laptop: Passkey = {
  id: passkeyIdSchema.parse('0b9e7c1e-3f5a-4d8e-9c2b-1a2b3c4d5e6f'),
  nickname: 'Laptop',
  deviceType: 'singleDevice',
  backedUp: false,
  createdAt: '2026-11-30T10:00:00.000Z',
  lastUsedAt: '2026-12-01T08:15:00.000Z',
};

const phone: Passkey = {
  id: passkeyIdSchema.parse('5d2f8a90-7b1c-4e3d-8f6a-9b0c1d2e3f40'),
  nickname: 'Phone',
  deviceType: 'multiDevice',
  backedUp: true,
  createdAt: '2026-12-01T09:00:00.000Z',
  lastUsedAt: null,
};

const apiFailure = (status: number, code: string): FlowResult<never> => ({
  ok: false,
  error: { kind: 'api', status, code, message: code },
});

const stepUpRequired = apiFailure(403, 'step-up-required');

const steppedUp: FlowResult<StepUpResponse> = {
  ok: true,
  data: { elevatedUntil: '2026-12-01T12:10:00.000Z' },
};

/** A fake passkey API over an in-memory list, so a refreshed list shows each change. */
const fakeManagement = (initial: readonly Passkey[]) => {
  let stored = [...initial];
  const list = vi.fn<PasskeyManagement['list']>(() =>
    Promise.resolve<ApiResult<PasskeyListResponse>>({ ok: true, data: { passkeys: stored } }),
  );
  const add = vi.fn<PasskeyManagement['add']>((nickname) => {
    const added = { ...phone, nickname };
    stored = [...stored, added];
    return Promise.resolve({ ok: true, data: added });
  });
  const rename = vi.fn<PasskeyManagement['rename']>(({ id, nickname }) => {
    stored = stored.map((passkey) => (passkey.id === id ? { ...passkey, nickname } : passkey));
    const renamed = stored.find((passkey) => passkey.id === id);
    return Promise.resolve(
      renamed === undefined ? apiFailure(404, 'passkey-not-found') : { ok: true, data: renamed },
    );
  });
  const remove = vi.fn<PasskeyManagement['remove']>((id) => {
    stored = stored.filter((passkey) => passkey.id !== id);
    return Promise.resolve({ ok: true, data: undefined });
  });
  return { list, add, rename, remove };
};

const renderSection = ({
  locale = 'en',
  management,
  stepUp = vi.fn<AuthFlows['stepUp']>(),
}: {
  locale?: Locale;
  management: PasskeyManagement;
  stepUp?: AuthFlows['stepUp'];
}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PasskeysSection locale={locale} management={management} stepUp={stepUp} />
    </QueryClientProvider>,
  );
};

const row = (nickname: string) => screen.findByRole('listitem', { name: nickname });

const zoned = (iso: string, locale: Locale) => ({
  instant: new Date(iso),
  locale,
  timeZone: 'Europe/Bratislava',
});

describe('PasskeysSection', () => {
  it('lists the passkeys with when they were added and last used', async () => {
    renderSection({ management: fakeManagement([laptop, phone]) });

    expect(screen.getByRole('heading', { name: 'Passkeys' })).toBeDefined();
    const laptopRow = await row('Laptop');
    expect(laptopRow.textContent).toContain(
      `Added ${formatDate(zoned(laptop.createdAt, 'en'))} · Last used ${formatDateTime(zoned('2026-12-01T08:15:00.000Z', 'en'))}`,
    );
    expect((await row('Phone')).textContent).toContain('Not used yet');
  });

  it('shows the texts in Slovak', async () => {
    renderSection({ locale: 'sk', management: fakeManagement([laptop]) });

    expect(screen.getByRole('heading', { name: 'Passkey' })).toBeDefined();
    expect((await row('Laptop')).textContent).toContain(
      `Pridaný ${formatDate(zoned(laptop.createdAt, 'sk'))}`,
    );
  });

  it('does not offer to remove the only passkey', async () => {
    renderSection({ management: fakeManagement([laptop]) });

    const only = await row('Laptop');
    expect(within(only).queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(within(only).getByRole('button', { name: 'Rename' })).toBeDefined();
    expect(only.textContent).toContain('This is your only passkey, so it cannot be removed.');
  });

  it('offers to remove each passkey while there are several', async () => {
    renderSection({ management: fakeManagement([laptop, phone]) });

    for (const nickname of ['Laptop', 'Phone']) {
      expect(within(await row(nickname)).getByRole('button', { name: 'Remove' })).toBeDefined();
    }
  });

  it('adds a passkey and refreshes the list', async () => {
    const management = fakeManagement([laptop]);
    renderSection({ management });
    await row('Laptop');

    fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
    fireEvent.change(screen.getByLabelText('Passkey name'), { target: { value: '  iPad  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));

    expect(await row('iPad')).toBeDefined();
    expect(management.add).toHaveBeenCalledWith('iPad');
    expect(management.list).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Passkey added.')).toBeDefined();
    expect(screen.queryByLabelText('Passkey name')).toBeNull();
  });

  it('rejects an empty name without calling the API', async () => {
    const management = fakeManagement([laptop]);
    renderSection({ management });

    fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));

    expect(await screen.findByText('Enter a name for the passkey.')).toBeDefined();
    expect(management.add).not.toHaveBeenCalled();
  });

  it('asks for a step-up before adding when the API requires one', async () => {
    const management = fakeManagement([laptop]);
    management.add.mockResolvedValueOnce(stepUpRequired);
    const stepUp = vi.fn<AuthFlows['stepUp']>().mockResolvedValueOnce(steppedUp);
    renderSection({ management, stepUp });
    await row('Laptop');

    fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
    fireEvent.change(screen.getByLabelText('Passkey name'), { target: { value: 'iPad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));

    expect(await row('iPad')).toBeDefined();
    expect(stepUp).toHaveBeenCalledOnce();
    expect(management.add).toHaveBeenCalledTimes(2);
  });

  it('renames a passkey and refreshes the list', async () => {
    const management = fakeManagement([laptop, phone]);
    renderSection({ management });

    fireEvent.click(within(await row('Laptop')).getByRole('button', { name: 'Rename' }));
    const input = screen.getByLabelText('Passkey name');
    expect(input).toHaveProperty('value', 'Laptop');
    fireEvent.change(input, { target: { value: 'Work laptop' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await row('Work laptop')).toBeDefined();
    expect(management.rename).toHaveBeenCalledWith({ id: laptop.id, nickname: 'Work laptop' });
    expect(management.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText('Passkey name')).toBeNull();
  });

  it('removes a passkey after the confirmation and refreshes the list', async () => {
    const management = fakeManagement([laptop, phone]);
    renderSection({ management });

    const phoneRow = await row('Phone');
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Remove' }));
    expect(phoneRow.textContent).toContain('Remove the passkey “Phone”?');
    expect(management.remove).not.toHaveBeenCalled();
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Remove passkey' }));

    await waitFor(() => {
      expect(screen.queryByRole('listitem', { name: 'Phone' })).toBeNull();
    });
    expect(management.remove).toHaveBeenCalledWith(phone.id);
    expect(management.list).toHaveBeenCalledTimes(2);
    expect(within(await row('Laptop')).queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('keeps the passkey when the owner cancels the step-up', async () => {
    const management = fakeManagement([laptop, phone]);
    management.remove.mockResolvedValueOnce(stepUpRequired);
    const stepUp = vi.fn<AuthFlows['stepUp']>();
    renderSection({ management, stepUp });

    const phoneRow = await row('Phone');
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Remove passkey' }));
    const dialog = await within(phoneRow).findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(stepUp).not.toHaveBeenCalled();
    expect(management.remove).toHaveBeenCalledOnce();
    expect(within(phoneRow).queryByRole('alert')).toBeNull();
    expect(await row('Phone')).toBeDefined();
  });

  it('shows why a change was refused', async () => {
    const management = fakeManagement([laptop, phone]);
    management.remove.mockResolvedValueOnce(apiFailure(409, 'last-passkey'));
    renderSection({ management });

    const phoneRow = await row('Phone');
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(phoneRow).getByRole('button', { name: 'Remove passkey' }));

    expect((await within(phoneRow).findByRole('alert')).textContent).toBe(
      'The last passkey cannot be removed.',
    );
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
