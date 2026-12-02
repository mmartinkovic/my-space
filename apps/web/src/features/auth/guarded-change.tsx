'use client';

import { assertNever } from '@projectu/core-domain';
import type { Locale } from '@projectu/core-schemas';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { authErrorMessage } from './auth-error.ts';
import { authEventsQueryKey } from './auth-events-section.tsx';
import type { AuthFlows, FlowResult } from './auth-flows.ts';
import { useStepUp } from './step-up-prompt.tsx';

export type Submission =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly message: string };

/** Reloads the data a change affects. */
export type Refresh = () => Promise<void>;

export const primaryButtonClassName =
  'min-h-11 rounded-md bg-fill px-4 font-semibold text-on-fill transition-opacity disabled:opacity-60';
export const secondaryButtonClassName =
  'min-h-11 rounded-md border border-border bg-surface px-4 font-semibold transition-opacity disabled:opacity-60';

export const FailureMessage = ({ submission }: { readonly submission: Submission }) =>
  submission.status === 'failed' ? (
    <p role="alert" className="text-sm text-accent">
      {submission.message}
    </p>
  ) : null;

/**
 * Runs a step-up guarded change of a Settings → Security section and reports whether it was done.
 * The data is refreshed after the change is done or refused (a refusal like `passkey-not-found`
 * means the shown data is stale), never after the owner cancelled the step-up. A change that was
 * done also reloads the security log, where the server has recorded it.
 */
export const useGuardedChange = ({
  locale,
  stepUp,
  refresh,
}: {
  readonly locale: Locale;
  readonly stepUp: AuthFlows['stepUp'];
  readonly refresh: Refresh;
}) => {
  const { run, prompt } = useStepUp({ locale, stepUp });
  const queryClient = useQueryClient();
  const [submission, setSubmission] = useState<Submission>({ status: 'idle' });

  const change = async <Data,>(action: () => Promise<FlowResult<Data>>): Promise<boolean> => {
    setSubmission({ status: 'pending' });
    const result = await run(action);
    switch (result.status) {
      case 'cancelled':
        setSubmission({ status: 'idle' });
        return false;
      case 'failed':
        setSubmission({ status: 'failed', message: authErrorMessage(result.error, locale) });
        await refresh();
        return false;
      case 'done':
        // Not awaited: the change must not look pending while another section loads.
        void queryClient.invalidateQueries({ queryKey: authEventsQueryKey });
        await refresh();
        setSubmission({ status: 'idle' });
        return true;
      default:
        return assertNever(result);
    }
  };

  const reset = () => {
    setSubmission({ status: 'idle' });
  };

  return { change, reset, submission, prompt };
};

type ConfirmChangeProps = {
  readonly question: string;
  readonly submitLabel: string;
  readonly pendingLabel: string;
  readonly cancelLabel: string;
  readonly submission: Submission;
  /** The step-up prompt of `useGuardedChange`. */
  readonly prompt: ReactNode;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
};

/** Inline confirmation of a change that cannot be undone. */
export const ConfirmChange = ({
  question,
  submitLabel,
  pendingLabel,
  cancelLabel,
  submission,
  prompt,
  onConfirm,
  onCancel,
}: ConfirmChangeProps) => {
  const pending = submission.status === 'pending';
  return (
    <div className="flex flex-col gap-3">
      <p>{question}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending}
          className={primaryButtonClassName}
        >
          {pending ? pendingLabel : submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className={secondaryButtonClassName}
        >
          {cancelLabel}
        </button>
      </div>
      {prompt}
      <FailureMessage submission={submission} />
    </div>
  );
};
