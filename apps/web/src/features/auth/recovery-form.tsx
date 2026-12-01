'use client';

import { getDictionary } from '@projectu/core-i18n';
import { passkeyNicknameSchema, recoveryRequestSchema, type Locale } from '@projectu/core-schemas';
import { useRouter } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { authErrorMessage } from './auth-error.ts';
import { authFlows, type AuthFailure, type AuthFlows } from './auth-flows.ts';
import { checkTextField, problemOf, type FieldProblem } from './text-field-check.ts';
import { fieldErrorText, TextField } from './text-field.tsx';

type RecoveryFormProps = {
  readonly locale: Locale;
  /** The recovery flows; tests pass fakes, the page uses the browser's. */
  readonly recover?: AuthFlows['recover'];
  readonly registerRecoveryPasskey?: AuthFlows['registerRecoveryPasskey'];
};

type Submission =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly message: string };

/** `notice`: why the owner is back at step 1 (an expired recovery session), shown as an error. */
type RecoveryStep =
  { readonly step: 'code'; readonly notice: string | null } | { readonly step: 'passkey' };

/** The API rule plus "not blank": the server answers an empty code like an unknown one. */
const recoveryCodeSchema = recoveryRequestSchema.shape.code.trim().min(1);

const submitClassName =
  'min-h-11 rounded-md bg-fill px-4 font-semibold text-on-fill transition-opacity disabled:opacity-60';

/** A recovery session ended (expired or revoked) before the passkey was registered. */
const isRecoverySessionLost = (error: AuthFailure): boolean =>
  error.kind === 'api' && error.code === 'unauthorized';

const FailureMessage = ({ submission }: { submission: Submission }) =>
  submission.status === 'failed' ? (
    <p role="alert" className="text-sm text-accent">
      {submission.message}
    </p>
  ) : null;

type CodeStepProps = {
  readonly locale: Locale;
  readonly recover: AuthFlows['recover'];
  readonly notice: string | null;
  readonly onAccepted: () => void;
};

const CodeStep = ({ locale, recover, notice, onAccepted }: CodeStepProps) => {
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const [submission, setSubmission] = useState<Submission>(
    notice === null ? { status: 'idle' } : { status: 'failed', message: notice },
  );
  const { recovery: texts, validation } = getDictionary(locale).auth;
  const pending = submission.status === 'pending';

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checked = checkTextField(recoveryCodeSchema, code);
    setProblem(problemOf(checked));
    if (!checked.ok) return;

    setSubmission({ status: 'pending' });
    const result = await recover(checked.value);
    if (!result.ok) {
      setSubmission({ status: 'failed', message: authErrorMessage(result.error, locale) });
      return;
    }
    onAccepted();
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <p className="text-muted">{texts.codeIntro}</p>
      <TextField
        label={texts.codeLabel}
        hint={texts.codeHint}
        value={code}
        error={fieldErrorText({ problem, requiredText: validation.codeRequired, locale })}
        verbatim
        onChange={setCode}
      />
      <button type="submit" disabled={pending} className={submitClassName}>
        {pending ? texts.codePending : texts.codeSubmit}
      </button>
      <FailureMessage submission={submission} />
    </form>
  );
};

type PasskeyStepProps = {
  readonly locale: Locale;
  readonly register: AuthFlows['registerRecoveryPasskey'];
  readonly onRegistered: () => void;
  readonly onSessionLost: (message: string) => void;
};

const PasskeyStep = ({ locale, register, onRegistered, onSessionLost }: PasskeyStepProps) => {
  const [nickname, setNickname] = useState('');
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const [submission, setSubmission] = useState<Submission>({ status: 'idle' });
  const { recovery: texts, fields, validation } = getDictionary(locale).auth;
  const pending = submission.status === 'pending';

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checked = checkTextField(passkeyNicknameSchema, nickname);
    setProblem(problemOf(checked));
    if (!checked.ok) return;

    setSubmission({ status: 'pending' });
    const result = await register(checked.value);
    if (result.ok) {
      onRegistered();
      return;
    }
    const message = authErrorMessage(result.error, locale);
    if (isRecoverySessionLost(result.error)) {
      onSessionLost(message);
      return;
    }
    setSubmission({ status: 'failed', message });
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <p className="text-muted">{texts.passkeyIntro}</p>
      <TextField
        label={fields.nicknameLabel}
        hint={fields.nicknameHint}
        value={nickname}
        error={fieldErrorText({ problem, requiredText: validation.nicknameRequired, locale })}
        verbatim={false}
        onChange={setNickname}
      />
      <button type="submit" disabled={pending} className={submitClassName}>
        {pending ? texts.passkeyPending : texts.passkeySubmit}
      </button>
      <FailureMessage submission={submission} />
    </form>
  );
};

/**
 * Recovery with a one-time code (SECURITY.md §3 (4)): step 1 trades the code for a recovery
 * session, step 2 registers a new passkey with it and goes home. If the recovery session is gone
 * by step 2, the owner starts again at step 1 with a new code.
 */
export const RecoveryForm = ({
  locale,
  recover = authFlows.recover,
  registerRecoveryPasskey = authFlows.registerRecoveryPasskey,
}: RecoveryFormProps) => {
  const router = useRouter();
  const [step, setStep] = useState<RecoveryStep>({ step: 'code', notice: null });

  if (step.step === 'passkey') {
    return (
      <PasskeyStep
        locale={locale}
        register={registerRecoveryPasskey}
        onRegistered={() => {
          router.replace('/');
        }}
        onSessionLost={(message) => {
          setStep({ step: 'code', notice: message });
        }}
      />
    );
  }
  return (
    <CodeStep
      locale={locale}
      recover={recover}
      notice={step.notice}
      onAccepted={() => {
        setStep({ step: 'passkey' });
      }}
    />
  );
};
