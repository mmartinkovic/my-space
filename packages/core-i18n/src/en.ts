import { formatNumber } from './format.ts';
import { pluralEn } from './plural.ts';
import type { Dictionary } from './sk.ts';

const withNumber = (count: number, noun: string): string =>
  `${formatNumber({ value: count, locale: 'en' })} ${noun}`;

export const en = {
  nav: {
    dashboard: 'Dashboard',
    calendar: 'Calendar',
    school: 'School',
    inbox: 'Inbox',
    budget: 'Budget',
    f1: 'F1',
    tools: 'Tools',
    settings: 'Settings',
  },
  duration: {
    days: ({ count }) => withNumber(count, pluralEn(count, { one: 'day', other: 'days' })),
    hours: ({ count }) => withNumber(count, pluralEn(count, { one: 'hour', other: 'hours' })),
    minutes: ({ count }) => withNumber(count, pluralEn(count, { one: 'minute', other: 'minutes' })),
  },
  auth: {
    login: {
      title: 'Sign in',
      submit: 'Sign in with a passkey',
      pending: 'Waiting for the passkey…',
      recoveryLink: 'No access to your passkey? Use a recovery code',
    },
    errors: {
      ceremony: {
        unsupported: 'This browser or device does not support passkeys.',
        cancelled: 'The passkey prompt was cancelled or timed out. Try again.',
        'already-registered': 'This passkey is already registered. Choose another device.',
        failed: 'The passkey could not be used. Try again.',
      },
      api: {
        'challenge-expired': 'The request has expired. Try again.',
        'passkey-verification-failed': 'The passkey could not be verified. Try again.',
        'unknown-passkey': 'This passkey is not registered here.',
        'invalid-setup-token': 'The setup token is invalid or has expired.',
        'setup-unavailable': 'Setup is not available. If you already have a passkey, sign in.',
        'invalid-recovery-code': 'The recovery code is invalid or has already been used.',
        'passkey-already-registered': 'This passkey is already registered.',
        'rate-limited': 'Too many attempts. Wait a moment and try again.',
        unauthorized: 'Your sign-in has expired. Start again.',
        validation: 'The entered details are not valid.',
      },
      network: 'The server cannot be reached. Check your connection and try again.',
      unexpected: 'Something went wrong. Try again.',
    },
  },
} satisfies Dictionary;
