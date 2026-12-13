'use client';

import { assertNever } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import type { Locale, PushTestResponse } from '@projectu/core-schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { ApiRequestError } from '../../lib/unwrap.ts';
import { loadErrorMessage } from '../auth/auth-error.ts';
import { primaryButtonClassName, secondaryButtonClassName } from '../auth/guarded-change.tsx';
import {
  pushDevice,
  PushPermissionError,
  type PushDevice,
  type PushDeviceState,
} from './push-device.ts';

const pushDeviceQueryKey = ['push', 'device'] as const;

const pushErrorMessage = (error: Error, locale: Locale): string => {
  const texts = getDictionary(locale).settings.notifications.push;
  if (error instanceof PushPermissionError) return texts.notAllowed;
  if (!(error instanceof ApiRequestError)) return texts.failed;
  // Without VAPID keys the backend does not register the push routes.
  return error.error.kind === 'api' && error.error.code === 'not-found'
    ? texts.notConfigured
    : loadErrorMessage(error, locale);
};

type ErrorTextProps = { readonly locale: Locale; readonly error: Error | null };

const ErrorText = ({ locale, error }: ErrorTextProps) =>
  error === null ? null : (
    <p role="alert" className="text-sm text-accent">
      {pushErrorMessage(error, locale)}
    </p>
  );

type PartProps = { readonly locale: Locale; readonly device: PushDevice };

const EnableButton = ({ locale, device }: PartProps) => {
  const texts = getDictionary(locale).settings.notifications.push;
  const queryClient = useQueryClient();
  const enable = useMutation({
    mutationFn: device.enable,
    onSettled: () => queryClient.invalidateQueries({ queryKey: pushDeviceQueryKey }),
  });
  return (
    <>
      <button
        type="button"
        disabled={enable.isPending}
        onClick={() => {
          enable.mutate();
        }}
        className={`${primaryButtonClassName} self-start`}
      >
        {enable.isPending ? texts.enabling : texts.enable}
      </button>
      <ErrorText locale={locale} error={enable.error} />
    </>
  );
};

const DeviceState = ({ locale, device }: PartProps) => {
  const texts = getDictionary(locale).settings.notifications.push;
  const state = useQuery({ queryKey: pushDeviceQueryKey, queryFn: device.state });

  const content = (current: PushDeviceState) => {
    switch (current) {
      case 'on':
        return <p className="text-success">{texts.enabled}</p>;
      case 'off':
        return <EnableButton locale={locale} device={device} />;
      case 'blocked':
        return <p>{texts.blocked}</p>;
      case 'needs-installed-app':
        return <p>{texts.needsInstalledApp}</p>;
      case 'unsupported':
        return <p>{texts.unsupported}</p>;
      default:
        return assertNever(current);
    }
  };

  switch (state.status) {
    case 'pending':
      return (
        <p role="status" className="text-muted">
          {texts.loading}
        </p>
      );
    case 'error':
      return <ErrorText locale={locale} error={state.error} />;
    case 'success':
      return content(state.data);
    default:
      return assertNever(state);
  }
};

const testOutcome = ({ delivered, failed, removed }: PushTestResponse, locale: Locale): string => {
  const texts = getDictionary(locale).settings.notifications.push;
  const undelivered = failed + removed;
  if (delivered + undelivered === 0) return texts.noDevices;
  return [
    ...(delivered > 0 ? [texts.delivered({ count: delivered })] : []),
    ...(undelivered > 0 ? [texts.undelivered({ count: undelivered })] : []),
  ].join(' ');
};

const TestNotification = ({ locale, device }: PartProps) => {
  const texts = getDictionary(locale).settings.notifications.push;
  const queryClient = useQueryClient();
  const test = useMutation({
    mutationFn: device.sendTest,
    // A failed delivery can delete the subscription of this device.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pushDeviceQueryKey }),
  });
  return (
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
      <p role="status" className="text-sm text-muted">
        {test.data === undefined ? '' : testOutcome(test.data, locale)}
      </p>
      <ErrorText locale={locale} error={test.error} />
    </div>
  );
};

type PushSectionProps = {
  readonly locale: Locale;
  /** This browser's Web Push; tests pass a fake. */
  readonly device?: PushDevice;
};

/**
 * Settings → Notifications: turns Web Push on for this device and sends a test notification
 * (features/notifications.md). On iOS the button appears only in the installed app.
 */
export const PushSection = ({ locale, device = pushDevice }: PushSectionProps) => {
  const texts = getDictionary(locale).settings.notifications.push;
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {texts.title}
        </h2>
        <p className="text-muted">{texts.intro}</p>
      </div>
      <DeviceState locale={locale} device={device} />
      <TestNotification locale={locale} device={device} />
    </section>
  );
};
