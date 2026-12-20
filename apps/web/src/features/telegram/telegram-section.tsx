'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale, TelegramTestResponse } from '@projectu/core-schemas';
import { useMutation } from '@tanstack/react-query';
import { useId } from 'react';
import { ApiRequestError } from '../../lib/unwrap.ts';
import { loadErrorMessage } from '../auth/auth-error.ts';
import { secondaryButtonClassName } from '../auth/guarded-change.tsx';
import { sendTelegramTestMessage, type SendTelegramTestMessage } from './test-message.ts';
import { WebhookStatusView } from './webhook-status-view.tsx';
import { loadTelegramStatus, type LoadTelegramStatus } from './webhook-status.ts';

const requestErrorMessage = (error: Error, locale: Locale): string =>
  // Without the bot token or the chat id the backend does not register the route.
  error instanceof ApiRequestError && error.error.kind === 'api' && error.error.code === 'not-found'
    ? getDictionary(locale).settings.notifications.telegram.notConfigured
    : loadErrorMessage(error, locale);

type FailureInput = {
  readonly result: TelegramTestResponse | undefined;
  readonly error: Error | null;
  readonly locale: Locale;
};

const failureMessage = ({ result, error, locale }: FailureInput): string | undefined => {
  if (error !== null) return requestErrorMessage(error, locale);
  return result?.status === 'failed'
    ? getDictionary(locale).settings.notifications.telegram.failures[result.reason]
    : undefined;
};

type TelegramSectionProps = {
  readonly locale: Locale;
  /** Sends the test message; tests pass a fake. */
  readonly sendTestMessage?: SendTelegramTestMessage;
  /** Reads the webhook status; tests pass a fake. */
  readonly loadStatus?: LoadTelegramStatus;
};

/**
 * Settings → Notifications: whether messages to the Telegram bot reach this app
 * (features/settings-and-system.md "Telegram status"), and a test message from the bot
 * (features/notifications.md).
 */
export const TelegramSection = ({
  locale,
  sendTestMessage = sendTelegramTestMessage,
  loadStatus = loadTelegramStatus,
}: TelegramSectionProps) => {
  const texts = getDictionary(locale).settings.notifications.telegram;
  const headingId = useId();
  const test = useMutation({ mutationFn: sendTestMessage });
  const failure = failureMessage({ result: test.data, error: test.error, locale });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold">
        {texts.title}
      </h2>
      <WebhookStatusView locale={locale} loadStatus={loadStatus} />
      <div className="flex flex-col gap-3">
        <p className="text-muted">{texts.testIntro}</p>
        <button
          type="button"
          disabled={test.isPending}
          onClick={() => {
            test.mutate();
          }}
          className={`${secondaryButtonClassName} self-start`}
        >
          {test.isPending ? texts.testing : texts.test}
        </button>
        <p role="status" className="text-sm text-success">
          {test.data?.status === 'delivered' ? texts.delivered : ''}
        </p>
        {failure === undefined ? null : (
          <p role="alert" className="text-sm text-accent">
            {failure}
          </p>
        )}
      </div>
    </section>
  );
};
