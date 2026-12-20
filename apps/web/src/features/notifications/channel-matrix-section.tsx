'use client';

import { assertNever } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import {
  channels,
  notificationTypes,
  type Channel,
  type Locale,
  type NotificationSettings,
  type NotificationType,
} from '@projectu/core-schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { loadErrorMessage } from '../auth/auth-error.ts';
import {
  notificationSettingsApi,
  notificationSettingsQueryKey,
  type NotificationSettingsApi,
} from './notification-settings.ts';

const isEnabled = ({
  settings,
  type,
  channel,
}: {
  readonly settings: NotificationSettings;
  readonly type: NotificationType;
  readonly channel: Channel;
}): boolean =>
  settings.preferences.some(
    (preference) =>
      preference.type === type && preference.channel === channel && preference.enabled,
  );

type PairSwitchProps = {
  readonly locale: Locale;
  readonly settingsApi: NotificationSettingsApi;
  readonly type: NotificationType;
  readonly channel: Channel;
  readonly stored: boolean;
};

/**
 * One type × channel switch, saved on its own. While the change is saved the switch shows the new
 * value; afterwards it shows what the server has stored, so a refused change returns to it.
 */
const PairSwitch = ({ locale, settingsApi, type, channel, stored }: PairSwitchProps) => {
  const dictionary = getDictionary(locale);
  const texts = dictionary.settings.notifications.matrix;
  const channelName = dictionary.notificationNames.channels[channel];
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (enabled: boolean) =>
      settingsApi.update({ preferences: [{ type, channel, enabled }] }),
    onSuccess: (settings) => {
      queryClient.setQueryData(notificationSettingsQueryKey, settings);
    },
    // Answers of changes saved at the same time may arrive in any order; the reload settles it.
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationSettingsQueryKey }),
  });
  const checked = save.isPending ? save.variables : stored;

  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={save.isPending}
          aria-label={texts.switchLabel({
            type: dictionary.notificationNames.types[type],
            channel: channelName,
          })}
          onChange={(event) => {
            save.mutate(event.target.checked);
          }}
          className="size-5 accent-fill"
        />
        <span>{channelName}</span>
      </label>
      {save.isError && (
        <p role="alert" className="text-sm text-accent">
          {texts.notSaved({ channel: channelName })} {loadErrorMessage(save.error, locale)}
        </p>
      )}
    </div>
  );
};

type TypeRowProps = {
  readonly locale: Locale;
  readonly settingsApi: NotificationSettingsApi;
  readonly settings: NotificationSettings;
  readonly type: NotificationType;
};

const TypeRow = ({ locale, settingsApi, settings, type }: TypeRowProps) => {
  const dictionary = getDictionary(locale);
  const nameId = useId();
  const sentNowhere = channels.every((channel) => !isEnabled({ settings, type, channel }));
  return (
    <li aria-labelledby={nameId} className="flex flex-col gap-1 py-3">
      <p id={nameId} className="font-semibold">
        {dictionary.notificationNames.types[type]}
      </p>
      <div className="flex flex-wrap gap-x-6">
        {channels.map((channel) => (
          <PairSwitch
            key={channel}
            locale={locale}
            settingsApi={settingsApi}
            type={type}
            channel={channel}
            stored={isEnabled({ settings, type, channel })}
          />
        ))}
      </div>
      {sentNowhere && (
        <p className="text-sm text-muted">{dictionary.settings.notifications.matrix.nowhere}</p>
      )}
    </li>
  );
};

type ChannelMatrixSectionProps = {
  readonly locale: Locale;
  /** The settings over the API; tests pass ones with a fake server. */
  readonly settingsApi?: NotificationSettingsApi;
};

/**
 * Settings → Notifications: which channels each notification type goes to
 * (features/notifications.md "Default routing"). The dispatcher reads the matrix when it sends,
 * so a change also applies to notifications planned earlier.
 */
export const ChannelMatrixSection = ({
  locale,
  settingsApi = notificationSettingsApi,
}: ChannelMatrixSectionProps) => {
  const dictionary = getDictionary(locale);
  const texts = dictionary.settings.notifications.matrix;
  const headingId = useId();
  const settings = useQuery({ queryKey: notificationSettingsQueryKey, queryFn: settingsApi.read });

  const content = () => {
    switch (settings.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {dictionary.settings.notifications.loadingSettings}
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
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {notificationTypes.map((type) => (
              <TypeRow
                key={type}
                locale={locale}
                settingsApi={settingsApi}
                settings={settings.data}
                type={type}
              />
            ))}
          </ul>
        );
      default:
        return assertNever(settings);
    }
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {texts.title}
        </h2>
        <p className="text-muted">{texts.intro}</p>
      </div>
      {content()}
    </section>
  );
};
