'use client';

import { assertNever } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import type {
  Locale,
  NotificationDelivery,
  NotificationListItem,
  NotificationStatus,
} from '@projectu/core-schemas';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { loadErrorMessage } from '../auth/auth-error.ts';
import {
  generalError,
  isMissingPushSubscription,
  notificationListSource,
  type NotificationListSource,
} from './notification-list.ts';
import { Details, Section, Time } from './system-summary-view.tsx';

export const notificationListQueryKey = ['notifications', 'list'] as const;

const statusColors: Readonly<Record<NotificationStatus, string>> = {
  pending: 'text-muted',
  sending: 'text-muted',
  sent: 'text-success',
  failed: 'text-accent',
  cancelled: 'text-muted',
  expired: 'text-warning',
};

type DeliveryResultProps = { readonly locale: Locale; readonly delivery: NotificationDelivery };

const DeliveryResult = ({ locale, delivery }: DeliveryResultProps) => {
  const texts = getDictionary(locale).system.notifications;
  if (delivery.status === 'sent') {
    return <span className="text-success">{texts.delivered}</span>;
  }
  return (
    <>
      <span className="text-accent">{texts.undelivered}</span>
      {isMissingPushSubscription(delivery) ? (
        <>
          {` · ${texts.noPushSubscription} `}
          <Link href="/settings/notifications" className="text-accent underline">
            {texts.enablePush}
          </Link>
        </>
      ) : (
        delivery.error !== null && ` · ${delivery.error}`
      )}
    </>
  );
};

type NotificationRowProps = {
  readonly locale: Locale;
  readonly notification: NotificationListItem;
};

const NotificationRow = ({ locale, notification }: NotificationRowProps) => {
  const { notificationNames, system } = getDictionary(locale);
  const texts = system.notifications;
  const { type, status, scheduledFor, sentAt, deliveries } = notification;
  const nameId = useId();
  const error = generalError(notification);

  const rows: (readonly [string, ReactNode])[] = [
    [texts.scheduledFor, <Time key="scheduled" locale={locale} instant={scheduledFor} />],
  ];
  if (sentAt !== null) {
    rows.push([texts.sentAt, <Time key="sent" locale={locale} instant={sentAt} />]);
  }
  for (const delivery of deliveries) {
    rows.push([
      notificationNames.channels[delivery.channel],
      <DeliveryResult key={delivery.channel} locale={locale} delivery={delivery} />,
    ]);
  }
  if (error !== null) {
    rows.push([texts.error, error]);
  }

  return (
    <li aria-labelledby={nameId} className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 id={nameId} className="font-semibold">
          {notificationNames.types[type]}
        </h4>
        <p className={`text-sm font-semibold ${statusColors[status]}`}>{texts.status[status]}</p>
      </div>
      <Details rows={rows} />
    </li>
  );
};

type NotificationListProps = {
  readonly locale: Locale;
  readonly texts: { readonly title: string; readonly empty: string };
  readonly notifications: readonly NotificationListItem[];
};

const NotificationList = ({ locale, texts, notifications }: NotificationListProps) => {
  const headingId = useId();
  return (
    <div className="flex flex-col gap-2">
      <h3 id={headingId} className="font-semibold">
        {texts.title}
      </h3>
      {notifications.length === 0 ? (
        <p className="text-muted">{texts.empty}</p>
      ) : (
        <ul
          aria-labelledby={headingId}
          className="flex flex-col divide-y divide-border border-y border-border"
        >
          {notifications.map((notification) => (
            <NotificationRow key={notification.id} locale={locale} notification={notification} />
          ))}
        </ul>
      )}
    </div>
  );
};

type NotificationsSectionProps = {
  readonly locale: Locale;
  /** Notification list API call; tests pass a fake server's, the page uses the browser's. */
  readonly source?: NotificationListSource;
};

/**
 * The System page's notifications: what is planned and how the latest ones turned out on each
 * channel (features/settings-and-system.md "System page"). It loads on its own, so a failure here
 * leaves the rest of the page readable. Read-only.
 */
export const NotificationsSection = ({
  locale,
  source = notificationListSource,
}: NotificationsSectionProps) => {
  const texts = getDictionary(locale).system.notifications;
  const list = useQuery({ queryKey: notificationListQueryKey, queryFn: source.load });

  const content = () => {
    switch (list.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {texts.loading}
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="text-sm text-accent">
            {loadErrorMessage(list.error, locale)}
          </p>
        );
      case 'success':
        return (
          <>
            <NotificationList
              locale={locale}
              texts={texts.upcoming}
              notifications={list.data.upcoming}
            />
            <NotificationList
              locale={locale}
              texts={texts.recent}
              notifications={list.data.recent}
            />
          </>
        );
      default:
        return assertNever(list);
    }
  };

  return (
    <Section title={texts.title} intro={texts.intro}>
      {content()}
    </Section>
  );
};
