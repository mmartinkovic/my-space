'use client';

import { assertNever } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import { quietHoursSchema, type Locale, type NotificationSettings } from '@projectu/core-schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SyntheticEvent } from 'react';
import { loadErrorMessage } from '../auth/auth-error.ts';
import { primaryButtonClassName } from '../auth/guarded-change.tsx';
import {
  notificationSettingsApi,
  notificationSettingsQueryKey,
  type NotificationSettingsApi,
} from './notification-settings.ts';

type QuietHours = NotificationSettings['quietHours'];

type TimeFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly error: string | null;
  readonly describedBy: string;
  readonly onChange: (value: string) => void;
};

const TimeField = ({ label, value, error, describedBy, onChange }: TimeFieldProps) => {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input
        id={id}
        type="time"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        aria-invalid={error !== null}
        aria-describedby={error === null ? describedBy : `${describedBy} ${errorId}`}
        className="min-h-11 w-32 rounded-md border border-border bg-surface px-3 text-text tabular-nums"
      />
      {error !== null && (
        <p id={errorId} className="text-sm text-accent">
          {error}
        </p>
      )}
    </div>
  );
};

type QuietHoursFormProps = {
  readonly locale: Locale;
  readonly settingsApi: NotificationSettingsApi;
  readonly stored: QuietHours;
};

/** Start and end saved together; the times are checked with the API's rule first. */
const QuietHoursForm = ({ locale, settingsApi, stored }: QuietHoursFormProps) => {
  const texts = getDictionary(locale).settings.notifications.quietHours;
  const notesId = useId();
  const [times, setTimes] = useState<QuietHours>(stored);
  const [checked, setChecked] = useState(false);
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (quietHours: QuietHours) => settingsApi.update({ quietHours }),
    onSuccess: (settings) => {
      queryClient.setQueryData(notificationSettingsQueryKey, settings);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationSettingsQueryKey }),
  });

  const fieldError = (value: string): string | null =>
    checked && !quietHoursSchema.shape.start.safeParse(value).success ? texts.timeRequired : null;

  const change = (part: keyof QuietHours) => (value: string) => {
    setTimes((current) => ({ ...current, [part]: value }));
    save.reset();
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    const parsed = quietHoursSchema.safeParse(times);
    if (parsed.success) save.mutate(parsed.data);
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-4">
        <TimeField
          label={texts.start}
          value={times.start}
          error={fieldError(times.start)}
          describedBy={notesId}
          onChange={change('start')}
        />
        <TimeField
          label={texts.end}
          value={times.end}
          error={fieldError(times.end)}
          describedBy={notesId}
          onChange={change('end')}
        />
      </div>
      <div id={notesId} className="flex flex-col gap-1 text-sm text-muted">
        <p>{texts.sameTimeOff}</p>
        <p>{texts.exempt}</p>
      </div>
      {stored.start === stored.end && <p className="font-semibold">{texts.off}</p>}
      <button
        type="submit"
        disabled={save.isPending}
        className={`${primaryButtonClassName} self-start`}
      >
        {save.isPending ? texts.saving : texts.save}
      </button>
      {save.isSuccess && (
        <p role="status" className="text-sm font-semibold text-success">
          {texts.saved}
        </p>
      )}
      {save.isError && (
        <p role="alert" className="text-sm text-accent">
          {loadErrorMessage(save.error, locale)}
        </p>
      )}
    </form>
  );
};

type QuietHoursSectionProps = {
  readonly locale: Locale;
  /** The settings over the API; tests pass ones with a fake server. */
  readonly settingsApi?: NotificationSettingsApi;
};

/**
 * Settings → Notifications: the daily window in which notifications wait
 * (features/notifications.md "Rules"). The window may wrap midnight; the same time twice is off.
 */
export const QuietHoursSection = ({
  locale,
  settingsApi = notificationSettingsApi,
}: QuietHoursSectionProps) => {
  const texts = getDictionary(locale).settings.notifications;
  const headingId = useId();
  const settings = useQuery({ queryKey: notificationSettingsQueryKey, queryFn: settingsApi.read });

  const content = () => {
    switch (settings.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {texts.loadingSettings}
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="text-sm text-accent">
            {loadErrorMessage(settings.error, locale)}
          </p>
        );
      case 'success':
        return (
          <QuietHoursForm
            locale={locale}
            settingsApi={settingsApi}
            stored={settings.data.quietHours}
          />
        );
      default:
        return assertNever(settings);
    }
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {texts.quietHours.title}
        </h2>
        <p className="text-muted">{texts.quietHours.intro}</p>
      </div>
      {content()}
    </section>
  );
};
