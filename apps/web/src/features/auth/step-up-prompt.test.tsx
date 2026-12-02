// @vitest-environment jsdom
import { assertNever } from '@projectu/core-domain';
import type { Locale, StepUpResponse } from '@projectu/core-schemas';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthFailure, AuthFlows, FlowResult } from './auth-flows.ts';
import { useStepUp, type ProtectedResult } from './step-up-prompt.tsx';

afterEach(cleanup);

const apiFailure = (status: number, code: string): FlowResult<never> => ({
  ok: false,
  error: { kind: 'api', status, code, message: code },
});

const stepUpRequired = apiFailure(403, 'step-up-required');
const removed: FlowResult<string> = { ok: true, data: 'removed' };
const steppedUp: FlowResult<StepUpResponse> = {
  ok: true,
  data: { elevatedUntil: '2026-12-01T12:10:00.000Z' },
};
const cancelledPrompt: FlowResult<never> = {
  ok: false,
  error: { kind: 'ceremony', reason: 'cancelled', cause: undefined },
};

const failureLabel = (error: AuthFailure): string => {
  switch (error.kind) {
    case 'api':
      return `api:${error.code}`;
    case 'ceremony':
      return `ceremony:${error.reason}`;
    case 'network':
    case 'invalid-response':
      return error.kind;
    default:
      return assertNever(error);
  }
};

const outcomeLabel = (result: ProtectedResult<string>): string => {
  switch (result.status) {
    case 'done':
      return `done:${result.data}`;
    case 'failed':
      return `failed:${failureLabel(result.error)}`;
    case 'cancelled':
      return 'cancelled';
    default:
      return assertNever(result);
  }
};

type HarnessProps = {
  readonly locale: Locale;
  readonly action: () => Promise<FlowResult<string>>;
  readonly stepUp: AuthFlows['stepUp'];
};

/** A protected "Remove" action, the way the security page sections use the guard. */
const Harness = ({ locale, action, stepUp }: HarnessProps) => {
  const { run, prompt } = useStepUp({ locale, stepUp });
  const [outcome, setOutcome] = useState('');
  return (
    <>
      <button
        type="button"
        onClick={() => {
          void run(action).then((result) => {
            setOutcome(outcomeLabel(result));
          });
        }}
      >
        Remove
      </button>
      {prompt}
      <output>{outcome}</output>
    </>
  );
};

/** An action answering the given results in turn. */
const actionAnswering = (...results: FlowResult<string>[]) => {
  const action = vi.fn<() => Promise<FlowResult<string>>>();
  for (const result of results) action.mockResolvedValueOnce(result);
  return action;
};

const stepUpAnswering = (...results: FlowResult<StepUpResponse>[]) => {
  const stepUp = vi.fn<AuthFlows['stepUp']>();
  for (const result of results) stepUp.mockResolvedValueOnce(result);
  return stepUp;
};

const renderHarness = ({
  locale = 'en',
  action,
  stepUp,
}: {
  locale?: Locale;
  action: HarnessProps['action'];
  stepUp: AuthFlows['stepUp'];
}) => {
  render(<Harness locale={locale} action={action} stepUp={stepUp} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
};

const outcome = async (text: string) => {
  await waitFor(() => {
    expect(screen.getByRole('status').textContent).toBe(text);
  });
};

const confirmButton = () => screen.getByRole('button', { name: 'Confirm with passkey' });

describe('useStepUp', () => {
  it('runs an allowed action without the prompt', async () => {
    const action = actionAnswering(removed);
    const stepUp = stepUpAnswering();
    renderHarness({ action, stepUp });

    await outcome('done:removed');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(stepUp).not.toHaveBeenCalled();
  });

  it('asks for a passkey on step-up-required and retries the action after the step-up', async () => {
    const action = actionAnswering(stepUpRequired, removed);
    const stepUp = stepUpAnswering(steppedUp);
    renderHarness({ action, stepUp });

    const dialog = await screen.findByRole('alertdialog', { name: 'Confirm it is you' });
    expect(dialog.textContent).toContain('Confirm it with your passkey.');
    // The focus is set by an effect, which can run after the dialog is already in the document.
    await waitFor(() => {
      expect(document.activeElement).toBe(confirmButton());
    });
    expect(stepUp).not.toHaveBeenCalled();

    fireEvent.click(confirmButton());

    await outcome('done:removed');
    expect(stepUp).toHaveBeenCalledOnce();
    expect(action).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('disables the prompt while the passkey is pending', async () => {
    const { promise, resolve } = Promise.withResolvers<FlowResult<StepUpResponse>>();
    const action = actionAnswering(stepUpRequired, removed);
    renderHarness({ action, stepUp: () => promise });

    fireEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));

    const pending = await screen.findByRole('button', { name: 'Waiting for the passkey…' });
    expect(pending.hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);

    resolve(steppedUp);

    await outcome('done:removed');
  });

  it('does not retry after a cancelled passkey prompt and lets the owner try again', async () => {
    const action = actionAnswering(stepUpRequired, removed);
    const stepUp = stepUpAnswering(cancelledPrompt, steppedUp);
    renderHarness({ action, stepUp });

    fireEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The passkey prompt was cancelled or timed out. Try again.',
    );
    expect(action).toHaveBeenCalledOnce();
    expect(screen.getByRole('status').textContent).toBe('');

    fireEvent.click(confirmButton());

    await outcome('done:removed');
    expect(stepUp).toHaveBeenCalledTimes(2);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('leaves the action undone when the owner cancels', async () => {
    const action = actionAnswering(stepUpRequired);
    const stepUp = stepUpAnswering(cancelledPrompt);
    renderHarness({ action, stepUp });

    fireEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await outcome('cancelled');
    expect(action).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('cancels with Escape without opening the passkey prompt', async () => {
    const action = actionAnswering(stepUpRequired);
    const stepUp = stepUpAnswering();
    renderHarness({ action, stepUp });

    fireEvent.keyDown(await screen.findByRole('alertdialog'), { key: 'Escape' });

    await outcome('cancelled');
    expect(stepUp).not.toHaveBeenCalled();
    expect(action).toHaveBeenCalledOnce();
  });

  it.each([
    { case: 'a refusal', result: apiFailure(409, 'last-passkey'), label: 'api:last-passkey' },
    {
      case: 'a network failure',
      result: { ok: false, error: { kind: 'network', cause: new TypeError('Failed to fetch') } },
      label: 'network',
    },
  ] as const)(
    'passes $case of the action through without the prompt',
    async ({ result, label }) => {
      const stepUp = stepUpAnswering();
      renderHarness({ action: actionAnswering(result), stepUp });

      await outcome(`failed:${label}`);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(stepUp).not.toHaveBeenCalled();
    },
  );

  it('ends the action with the error when the API refuses the step-up', async () => {
    const action = actionAnswering(stepUpRequired);
    const stepUp = stepUpAnswering(apiFailure(401, 'unauthorized'));
    renderHarness({ action, stepUp });

    fireEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));

    await outcome('failed:api:unauthorized');
    expect(action).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('retries the action only once', async () => {
    const action = actionAnswering(stepUpRequired, stepUpRequired);
    const stepUp = stepUpAnswering(steppedUp);
    renderHarness({ action, stepUp });

    fireEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));

    await outcome('failed:api:step-up-required');
    expect(stepUp).toHaveBeenCalledOnce();
    expect(action).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows the prompt in Slovak', async () => {
    renderHarness({
      locale: 'sk',
      action: actionAnswering(stepUpRequired),
      stepUp: stepUpAnswering(),
    });

    const dialog = await screen.findByRole('alertdialog', { name: 'Potvrď, že si to ty' });
    expect(dialog.textContent).toContain('Potvrdiť passkey');
    expect(dialog.textContent).toContain('Zrušiť');
  });
});
