'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { authErrorMessage } from './auth-error.ts';
import { authFlows, type AuthFailure, type AuthFlows, type FlowResult } from './auth-flows.ts';

/** How a protected action ended; `cancelled`: the owner declined the step-up, nothing changed. */
export type ProtectedResult<Data> =
  | { readonly status: 'done'; readonly data: Data }
  | { readonly status: 'failed'; readonly error: AuthFailure }
  | { readonly status: 'cancelled' };

export type StepUpGuard = {
  /** Runs the action; on 403 `step-up-required` asks for a passkey and retries it once. */
  readonly run: <Data>(action: () => Promise<FlowResult<Data>>) => Promise<ProtectedResult<Data>>;
  /** The confirmation prompt while a step-up is asked for, otherwise `null`; render it near the action. */
  readonly prompt: ReactNode;
};

type PromptState =
  | { readonly status: 'closed' }
  | { readonly status: 'asking'; readonly message: string | null }
  | { readonly status: 'verifying' };

type Answer = 'confirm' | 'cancel';

const isStepUpRequired = (error: AuthFailure): boolean =>
  error.kind === 'api' && error.code === 'step-up-required';

const settle = <Data,>(result: FlowResult<Data>): ProtectedResult<Data> =>
  result.ok ? { status: 'done', data: result.data } : { status: 'failed', error: result.error };

const confirmClassName =
  'min-h-11 rounded-md bg-fill px-4 font-semibold text-on-fill transition-opacity disabled:opacity-60';
const cancelClassName =
  'min-h-11 rounded-md border border-border bg-surface px-4 font-semibold transition-opacity disabled:opacity-60';

type StepUpPromptProps = {
  readonly locale: Locale;
  readonly verifying: boolean;
  /** Why the last attempt failed (a cancelled or failed passkey prompt). */
  readonly message: string | null;
  readonly onAnswer: (answer: Answer) => void;
};

const StepUpPrompt = ({ locale, verifying, message, onAnswer }: StepUpPromptProps) => {
  const texts = getDictionary(locale).auth.stepUp;
  const titleId = useId();
  const introId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!verifying) confirmRef.current?.focus();
  }, [verifying]);

  const cancelOnEscape = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !verifying) onAnswer('cancel');
  };

  return (
    <div
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={introId}
      onKeyDown={cancelOnEscape}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <p id={titleId} className="font-semibold">
        {texts.title}
      </p>
      <p id={introId} className="text-sm text-muted">
        {texts.intro}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          ref={confirmRef}
          type="button"
          onClick={() => {
            onAnswer('confirm');
          }}
          disabled={verifying}
          className={confirmClassName}
        >
          {verifying ? texts.pending : texts.confirm}
        </button>
        <button
          type="button"
          onClick={() => {
            onAnswer('cancel');
          }}
          disabled={verifying}
          className={cancelClassName}
        >
          {texts.cancel}
        </button>
      </div>
      {message !== null && (
        <p role="alert" className="text-sm text-accent">
          {message}
        </p>
      )}
    </div>
  );
};

/**
 * Guards actions that need a fresh passkey assertion (SECURITY.md §3 (3)). The action runs first;
 * only when the API answers 403 `step-up-required` does the prompt appear. The passkey prompt opens
 * from the owner's click on "confirm", never by itself. A failed passkey prompt can be retried in
 * place; an API refusal of the step-up ends the action with that error; cancelling ends it with
 * nothing done. After a successful step-up the action is retried exactly once.
 */
export const useStepUp = ({
  locale,
  stepUp = authFlows.stepUp,
}: {
  readonly locale: Locale;
  /** The step-up flow; tests pass a fake, the pages use the browser's. */
  readonly stepUp?: AuthFlows['stepUp'];
}): StepUpGuard => {
  const [state, setState] = useState<PromptState>({ status: 'closed' });
  const pendingAnswer = useRef<((answer: Answer) => void) | null>(null);

  const answer = (value: Answer) => {
    const resolve = pendingAnswer.current;
    pendingAnswer.current = null;
    resolve?.(value);
  };

  const ask = (message: string | null) =>
    new Promise<Answer>((resolve) => {
      answer('cancel');
      pendingAnswer.current = resolve;
      setState({ status: 'asking', message });
    });

  const stepUpWithConsent = async (message: string | null): Promise<ProtectedResult<undefined>> => {
    if ((await ask(message)) === 'cancel') {
      setState({ status: 'closed' });
      return { status: 'cancelled' };
    }
    setState({ status: 'verifying' });
    const result = await stepUp();
    if (!result.ok && result.error.kind === 'ceremony') {
      return stepUpWithConsent(authErrorMessage(result.error, locale));
    }
    setState({ status: 'closed' });
    return result.ok
      ? { status: 'done', data: undefined }
      : { status: 'failed', error: result.error };
  };

  const run = async <Data,>(action: () => Promise<FlowResult<Data>>) => {
    const first = await action();
    if (first.ok || !isStepUpRequired(first.error)) return settle(first);
    const steppedUp = await stepUpWithConsent(null);
    if (steppedUp.status !== 'done') return steppedUp;
    return settle(await action());
  };

  const prompt =
    state.status === 'closed' ? null : (
      <StepUpPrompt
        locale={locale}
        verifying={state.status === 'verifying'}
        message={state.status === 'asking' ? state.message : null}
        onAnswer={answer}
      />
    );

  return { run, prompt };
};
