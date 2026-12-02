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
    setup: {
      title: 'Setup',
      intro: 'Enter the setup token from the server and create your first passkey.',
      tokenLabel: 'Setup token',
      tokenHint: 'SETUP_TOKEN from the .env file, or the token printed by auth:reset.',
      submit: 'Create passkey',
      pending: 'Waiting for the passkey…',
    },
    recovery: {
      title: 'Recover access',
      codeIntro: 'Enter one of your recovery codes. Each code works once.',
      codeLabel: 'Recovery code',
      codeHint: 'Spaces, dashes and letter case do not matter.',
      codeSubmit: 'Continue',
      codePending: 'Checking the code…',
      passkeyIntro: 'The code is valid. Now register a new passkey on this device.',
      passkeySubmit: 'Create passkey',
      passkeyPending: 'Waiting for the passkey…',
    },
    fields: {
      nicknameLabel: 'Passkey name',
      nicknameHint: 'For example iPhone or Laptop.',
    },
    validation: {
      tokenRequired: 'Enter the setup token.',
      nicknameRequired: 'Enter a name for the passkey.',
      codeRequired: 'Enter a recovery code.',
      tooLong: ({ max }) =>
        `At most ${withNumber(max, pluralEn(max, { one: 'character', other: 'characters' }))}.`,
    },
    recoveryCodes: {
      title: 'Recovery codes',
      intro: 'Save these codes somewhere safe. Each one works once, and they are shown only now.',
      copy: 'Copy',
      copied: 'Copied.',
      copyFailed: 'Copying failed. Download the codes or write them down.',
      download: 'Download (.txt)',
      fileHeading: 'recovery codes. Each one works once.',
      confirm: 'I have saved the codes',
      continue: 'Continue',
    },
    stepUp: {
      title: 'Confirm it is you',
      intro: 'This is a sensitive action. Confirm it with your passkey.',
      confirm: 'Confirm with passkey',
      pending: 'Waiting for the passkey…',
      cancel: 'Cancel',
    },
    security: {
      title: 'Security',
      passkeys: {
        title: 'Passkeys',
        intro: 'The passkeys you can sign in with.',
        loading: 'Loading passkeys…',
        added: ({ date }) => `Added ${date}`,
        lastUsed: ({ date }) => `Last used ${date}`,
        neverUsed: 'Not used yet',
        onlyPasskey: 'This is your only passkey, so it cannot be removed. Add another one first.',
        rename: 'Rename',
        save: 'Save',
        saving: 'Saving…',
        cancel: 'Cancel',
        remove: 'Remove',
        removeConfirm: ({ nickname }) =>
          `Remove the passkey “${nickname}”? You will no longer be able to sign in with it.`,
        removeSubmit: 'Remove passkey',
        removing: 'Removing…',
        add: 'Add passkey',
        addIntro: 'Create a passkey on this device or on a security key.',
        addSubmit: 'Create passkey',
        addPending: 'Waiting for the passkey…',
        addDone: 'Passkey added.',
      },
      recoveryCodes: {
        title: 'Recovery codes',
        intro: 'A recovery code gets you back in if you lose all your passkeys.',
        loading: 'Loading the number of codes…',
        remaining: ({ count }) =>
          `${withNumber(count, pluralEn(count, { one: 'unused code', other: 'unused codes' }))} left.`,
        noneLeft: 'No unused codes left. Generate new ones.',
        regenerate: 'Generate new codes',
        regenerateConfirm: 'Generate new codes? All earlier codes stop working immediately.',
        regenerateSubmit: 'Replace codes',
        regenerating: 'Generating…',
        cancel: 'Cancel',
      },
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
        'passkey-not-found': 'This passkey no longer exists.',
        'last-passkey': 'The last passkey cannot be removed.',
      },
      network: 'The server cannot be reached. Check your connection and try again.',
      unexpected: 'Something went wrong. Try again.',
    },
  },
} satisfies Dictionary;
