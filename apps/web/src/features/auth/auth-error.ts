import { assertNever } from '@projectu/core-domain';
import { getDictionary, type Dictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { ApiRequestError } from '../../lib/unwrap.ts';
import type { AuthFailure } from './auth-flows.ts';

type ApiErrorMessages = Dictionary['auth']['errors']['api'];

/** Error codes of the auth routes that have their own text; any other code gets the generic one. */
export const authApiErrorCodes = [
  'challenge-expired',
  'passkey-verification-failed',
  'unknown-passkey',
  'invalid-setup-token',
  'setup-unavailable',
  'invalid-recovery-code',
  'passkey-already-registered',
  'rate-limited',
  'unauthorized',
  'validation',
  'passkey-not-found',
  'last-passkey',
  'session-not-found',
] as const satisfies readonly (keyof ApiErrorMessages)[];

type AuthApiErrorCode = (typeof authApiErrorCodes)[number];

const isAuthApiErrorCode = (code: string): code is AuthApiErrorCode =>
  authApiErrorCodes.some((known) => known === code);

/** The text the auth pages show for a failed flow, in the page's language. */
export const authErrorMessage = (error: AuthFailure, locale: Locale): string => {
  const messages = getDictionary(locale).auth.errors;
  switch (error.kind) {
    case 'ceremony':
      return messages.ceremony[error.reason];
    case 'api':
      return isAuthApiErrorCode(error.code) ? messages.api[error.code] : messages.unexpected;
    case 'network':
      return messages.network;
    case 'invalid-response':
      return messages.unexpected;
    default:
      return assertNever(error);
  }
};

/** The text a Settings → Security section shows when its data could not be loaded. */
export const loadErrorMessage = (error: Error, locale: Locale): string =>
  error instanceof ApiRequestError
    ? authErrorMessage(error.error, locale)
    : getDictionary(locale).auth.errors.unexpected;
