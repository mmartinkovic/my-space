'use client';

import { assertNever } from '@projectu/core-domain';
import { formatNumber, getDictionary } from '@projectu/core-i18n';
import type { Locale, TelegramDeliveryError, TelegramStatusResponse } from '@projectu/core-schemas';
import { useQuery } from '@tanstack/react-query';
import { loadErrorMessage } from '../auth/auth-error.ts';
import { secondaryButtonClassName } from '../auth/guarded-change.tsx';
import { Details, Time } from '../system/system-summary-view.tsx';
import { telegramStatusQueryKey, type LoadTelegramStatus } from './webhook-status.ts';

/** How the owner runs a backend command on the server (DEPLOYMENT.md §6). */
const cliPrefix = 'docker compose run --rm backend node src/cli.ts';

type CliStepProps = {
  readonly label: string;
  readonly command: 'telegram:whoami' | 'telegram:set-webhook';
};

const CliStep = ({ label, command }: CliStepProps) => (
  <div className="flex flex-col gap-1 text-sm">
    <p>{label}</p>
    <code className="font-mono wrap-anywhere">{`${cliPrefix} ${command}`}</code>
  </div>
);

type FailureProps = {
  readonly locale: Locale;
  readonly message: string;
  readonly retrying: boolean;
  readonly onRetry: () => void;
};

const Failure = ({ locale, message, retrying, onRetry }: FailureProps) => {
  const texts = getDictionary(locale).settings.notifications.telegram.webhook;
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="alert" className="text-sm text-accent">
        {message}
      </p>
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className={secondaryButtonClassName}
      >
        {retrying ? texts.loading : texts.retry}
      </button>
    </div>
  );
};

type PendingUpdatesProps = { readonly locale: Locale; readonly count: number };

const PendingUpdates = ({ locale, count }: PendingUpdatesProps) => (
  <Details
    rows={[
      [
        getDictionary(locale).settings.notifications.telegram.webhook.pendingUpdates,
        formatNumber({ value: count, locale }),
      ],
    ]}
  />
);

type LastDeliveryErrorProps = {
  readonly locale: Locale;
  readonly error: TelegramDeliveryError | null;
};

const LastDeliveryError = ({ locale, error }: LastDeliveryErrorProps) => {
  const texts = getDictionary(locale).settings.notifications.telegram.webhook;
  return error === null ? (
    <p className="text-sm text-muted">{texts.noDeliveryError}</p>
  ) : (
    <Details
      rows={[
        [texts.lastDeliveryError, error.message],
        [texts.lastDeliveryErrorAt, <Time key="at" locale={locale} instant={error.at} />],
      ]}
    />
  );
};

type StatusProps = {
  readonly locale: Locale;
  readonly status: TelegramStatusResponse;
  readonly checking: boolean;
  readonly onRetry: () => void;
};

const Status = ({ locale, status, checking, onRetry }: StatusProps) => {
  const texts = getDictionary(locale).settings.notifications.telegram.webhook;
  switch (status.status) {
    case 'not-configured':
      return (
        <>
          <p className="text-warning">{texts.status['not-configured']}</p>
          <CliStep label={texts.findChatId} command="telegram:whoami" />
          <CliStep label={texts.registerAfterRestart} command="telegram:set-webhook" />
        </>
      );
    case 'unreachable':
      return (
        <Failure
          locale={locale}
          message={texts.status.unreachable}
          retrying={checking}
          onRetry={onRetry}
        />
      );
    case 'registered':
      return (
        <>
          <p className="text-success">{texts.status.registered}</p>
          <PendingUpdates locale={locale} count={status.pendingUpdateCount} />
          <LastDeliveryError locale={locale} error={status.lastDeliveryError} />
        </>
      );
    case 'other-url':
    case 'not-registered':
      return (
        <>
          <p className="text-warning">{texts.status[status.status]}</p>
          <PendingUpdates locale={locale} count={status.pendingUpdateCount} />
          <CliStep label={texts.register} command="telegram:set-webhook" />
        </>
      );
    default:
      return assertNever(status);
  }
};

type WebhookStatusViewProps = {
  readonly locale: Locale;
  readonly loadStatus: LoadTelegramStatus;
};

/**
 * Whether messages sent to the bot reach this app, and what to run on the server when they do not
 * (features/settings-and-system.md "Telegram status").
 */
export const WebhookStatusView = ({ locale, loadStatus }: WebhookStatusViewProps) => {
  const status = useQuery({ queryKey: telegramStatusQueryKey, queryFn: loadStatus });
  const retry = () => void status.refetch();

  switch (status.status) {
    case 'pending':
      return (
        <p role="status" className="text-muted">
          {getDictionary(locale).settings.notifications.telegram.webhook.loading}
        </p>
      );
    case 'error':
      return (
        <Failure
          locale={locale}
          message={loadErrorMessage(status.error, locale)}
          retrying={status.isFetching}
          onRetry={retry}
        />
      );
    case 'success':
      return (
        <Status locale={locale} status={status.data} checking={status.isFetching} onRetry={retry} />
      );
    default:
      return assertNever(status);
  }
};
