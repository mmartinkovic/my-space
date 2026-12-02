'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { authErrorMessage } from './auth-error.ts';
import { signOut, type SignOut } from './auth-flows.ts';
import {
  ConfirmChange,
  FailureMessage,
  secondaryButtonClassName,
  type Submission,
} from './guarded-change.tsx';

type SignOutSectionProps = {
  readonly locale: Locale;
  /** Logout API calls; tests pass fakes, the page uses the browser's. */
  readonly actions?: SignOut;
};

/**
 * Settings → Security: ends the current session, or every session after a confirmation
 * (SECURITY.md §3 (6)). The buttons stay disabled from the click until the navigation to `/login`.
 */
export const SignOutSection = ({ locale, actions = signOut }: SignOutSectionProps) => {
  const texts = getDictionary(locale).auth.security.signOut;
  const headingId = useId();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [submission, setSubmission] = useState<Submission>({ status: 'idle' });
  const pending = submission.status === 'pending';

  const leave = async (action: SignOut[keyof SignOut]) => {
    setSubmission({ status: 'pending' });
    const result = await action();
    if (!result.ok) {
      setSubmission({ status: 'failed', message: authErrorMessage(result.error, locale) });
      return;
    }
    // Nothing the ended session loaded may stay in memory for whoever uses the browser next.
    queryClient.clear();
    router.replace('/login');
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {texts.title}
        </h2>
        <p className="text-muted">{texts.intro}</p>
      </div>
      {confirming ? (
        <ConfirmChange
          question={texts.everywhereConfirm}
          submitLabel={texts.everywhereSubmit}
          pendingLabel={texts.pending}
          cancelLabel={texts.cancel}
          submission={submission}
          prompt={null}
          onConfirm={() => void leave(actions.everywhere)}
          onCancel={() => {
            setSubmission({ status: 'idle' });
            setConfirming(false);
          }}
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void leave(actions.here)}
              disabled={pending}
              className={secondaryButtonClassName}
            >
              {pending ? texts.pending : texts.here}
            </button>
            <button
              type="button"
              onClick={() => {
                setSubmission({ status: 'idle' });
                setConfirming(true);
              }}
              disabled={pending}
              className={secondaryButtonClassName}
            >
              {texts.everywhere}
            </button>
          </div>
          <FailureMessage submission={submission} />
        </>
      )}
    </section>
  );
};
