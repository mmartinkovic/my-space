'use client';

import { getDictionary } from '@projectu/core-i18n';
import {
  passkeyNicknameSchema,
  setupOptionsRequestSchema,
  type Locale,
} from '@projectu/core-schemas';
import { useRouter } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { authErrorMessage } from './auth-error.ts';
import { authFlows, type AuthFlows } from './auth-flows.ts';
import { RecoveryCodes } from './recovery-codes.tsx';
import { checkTextField, problemOf, type FieldProblem } from './text-field-check.ts';
import { fieldErrorText, TextField } from './text-field.tsx';

type SetupFormProps = {
  readonly locale: Locale;
  /** The setup flow; tests pass a fake, the page uses the browser's. */
  readonly setup?: AuthFlows['setup'];
};

type SetupState =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly message: string }
  | { readonly status: 'done'; readonly recoveryCodes: readonly string[] };

type FieldProblems = {
  readonly setupToken: FieldProblem | null;
  readonly nickname: FieldProblem | null;
};

const noProblems: FieldProblems = { setupToken: null, nickname: null };

const setupTokenSchema = setupOptionsRequestSchema.shape.setupToken;

/**
 * First passkey (or the one after `auth:reset`): setup token and passkey name, checked with the
 * API's rules before the ceremony; on success the recovery codes are shown once, then home.
 */
export const SetupForm = ({ locale, setup = authFlows.setup }: SetupFormProps) => {
  const router = useRouter();
  const [setupToken, setSetupToken] = useState('');
  const [nickname, setNickname] = useState('');
  const [problems, setProblems] = useState<FieldProblems>(noProblems);
  const [state, setState] = useState<SetupState>({ status: 'idle' });
  const { setup: texts, fields, validation } = getDictionary(locale).auth;
  const pending = state.status === 'pending';

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = checkTextField(setupTokenSchema, setupToken);
    const name = checkTextField(passkeyNicknameSchema, nickname);
    setProblems({ setupToken: problemOf(token), nickname: problemOf(name) });
    if (!token.ok || !name.ok) return;

    setState({ status: 'pending' });
    const result = await setup({ setupToken: token.value, nickname: name.value });
    if (!result.ok) {
      setState({ status: 'failed', message: authErrorMessage(result.error, locale) });
      return;
    }
    setState({ status: 'done', recoveryCodes: result.data.recoveryCodes });
  };

  if (state.status === 'done') {
    return (
      <RecoveryCodes
        locale={locale}
        codes={state.recoveryCodes}
        onDone={() => {
          router.replace('/');
        }}
      />
    );
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <p className="text-muted">{texts.intro}</p>
      <TextField
        label={texts.tokenLabel}
        hint={texts.tokenHint}
        value={setupToken}
        error={fieldErrorText({
          problem: problems.setupToken,
          requiredText: validation.tokenRequired,
          locale,
        })}
        verbatim
        onChange={setSetupToken}
      />
      <TextField
        label={fields.nicknameLabel}
        hint={fields.nicknameHint}
        value={nickname}
        error={fieldErrorText({
          problem: problems.nickname,
          requiredText: validation.nicknameRequired,
          locale,
        })}
        verbatim={false}
        onChange={setNickname}
      />
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 rounded-md bg-fill px-4 font-semibold text-on-fill transition-opacity disabled:opacity-60"
      >
        {pending ? texts.pending : texts.submit}
      </button>
      {state.status === 'failed' && (
        <p role="alert" className="text-sm text-accent">
          {state.message}
        </p>
      )}
    </form>
  );
};
