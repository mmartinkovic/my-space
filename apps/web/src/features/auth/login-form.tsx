'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authErrorMessage } from './auth-error.ts';
import { authFlows, type AuthFlows } from './auth-flows.ts';

type LoginFormProps = {
  readonly locale: Locale;
  /** The login flow; tests pass a fake, the page uses the browser's. */
  readonly login?: AuthFlows['login'];
};

type LoginState =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly message: string };

/**
 * Passkey sign-in: one button runs the login ceremony and goes home on success. The button stays
 * disabled from the click until the navigation, so the prompt cannot be opened twice.
 */
export const LoginForm = ({ locale, login = authFlows.login }: LoginFormProps) => {
  const router = useRouter();
  const [state, setState] = useState<LoginState>({ status: 'idle' });
  const texts = getDictionary(locale).auth.login;
  const pending = state.status === 'pending';

  const signIn = async () => {
    setState({ status: 'pending' });
    const result = await login();
    if (result.ok) {
      router.replace('/');
      return;
    }
    setState({ status: 'failed', message: authErrorMessage(result.error, locale) });
  };

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={() => void signIn()}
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
      <Link href="/recovery" className="text-sm text-muted underline hover:text-text">
        {texts.recoveryLink}
      </Link>
    </div>
  );
};
