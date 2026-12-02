'use client';

import { assertNever } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { unwrap } from '../../lib/unwrap.ts';
import { loadErrorMessage } from './auth-error.ts';
import {
  authFlows,
  recoveryCodeManagement,
  type AuthFlows,
  type RecoveryCodeManagement,
} from './auth-flows.ts';
import {
  ConfirmChange,
  secondaryButtonClassName,
  useGuardedChange,
  type Refresh,
} from './guarded-change.tsx';
import { RecoveryCodes } from './recovery-codes.tsx';

const recoveryCodesQueryKey = ['auth', 'recovery-codes'] as const;

type RegenerateCodesProps = {
  readonly locale: Locale;
  readonly regenerate: RecoveryCodeManagement['regenerate'];
  readonly stepUp: AuthFlows['stepUp'];
  readonly refresh: Refresh;
  readonly onRegenerated: (codes: readonly string[]) => void;
};

const RegenerateCodes = ({
  locale,
  regenerate,
  stepUp,
  refresh,
  onRegenerated,
}: RegenerateCodesProps) => {
  const [confirming, setConfirming] = useState(false);
  const { change, reset, submission, prompt } = useGuardedChange({ locale, stepUp, refresh });
  const texts = getDictionary(locale).auth.security.recoveryCodes;

  const submit = () =>
    change(async () => {
      const result = await regenerate();
      // Handed over before the count is refreshed: the old codes are already gone, so the new
      // ones must be shown even if that refresh hangs or fails.
      if (result.ok) onRegenerated(result.data.recoveryCodes);
      return result;
    });

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => {
          setConfirming(true);
        }}
        className={`${secondaryButtonClassName} self-start`}
      >
        {texts.regenerate}
      </button>
    );
  }

  return (
    <ConfirmChange
      question={texts.regenerateConfirm}
      submitLabel={texts.regenerateSubmit}
      pendingLabel={texts.regenerating}
      cancelLabel={texts.cancel}
      submission={submission}
      prompt={prompt}
      onConfirm={() => void submit()}
      onCancel={() => {
        reset();
        setConfirming(false);
      }}
    />
  );
};

type RecoveryCodesSectionProps = {
  readonly locale: Locale;
  /** Recovery code API calls; tests pass fakes, the page uses the browser's. */
  readonly management?: RecoveryCodeManagement;
  readonly stepUp?: AuthFlows['stepUp'];
};

/**
 * Settings → Security: how many recovery codes are left, and generating a new batch
 * (features/auth.md). The new codes live only in this component's state and replace the section
 * until the owner confirms they are saved.
 */
export const RecoveryCodesSection = ({
  locale,
  management = recoveryCodeManagement,
  stepUp = authFlows.stepUp,
}: RecoveryCodesSectionProps) => {
  const texts = getDictionary(locale).auth.security.recoveryCodes;
  const headingId = useId();
  const [newCodes, setNewCodes] = useState<readonly string[] | null>(null);
  const queryClient = useQueryClient();
  const codeStatus = useQuery({
    queryKey: recoveryCodesQueryKey,
    queryFn: () => unwrap(management.status()),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: recoveryCodesQueryKey });

  if (newCodes !== null) {
    return (
      <RecoveryCodes
        locale={locale}
        codes={newCodes}
        onDone={() => {
          setNewCodes(null);
        }}
      />
    );
  }

  const remaining = () => {
    switch (codeStatus.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {texts.loading}
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="text-sm text-accent">
            {loadErrorMessage(codeStatus.error, locale)}
          </p>
        );
      case 'success':
        return codeStatus.data.remaining === 0 ? (
          <p className="text-accent">{texts.noneLeft}</p>
        ) : (
          <p>{texts.remaining({ count: codeStatus.data.remaining })}</p>
        );
      default:
        return assertNever(codeStatus);
    }
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {texts.title}
        </h2>
        <p className="text-muted">{texts.intro}</p>
      </div>
      {remaining()}
      <RegenerateCodes
        locale={locale}
        regenerate={management.regenerate}
        stepUp={stepUp}
        refresh={refresh}
        onRegenerated={setNewCodes}
      />
    </section>
  );
};
