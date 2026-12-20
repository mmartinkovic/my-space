import { getDictionary } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import { ChannelMatrixSection } from '../../../features/notifications/channel-matrix-section.tsx';
import { PushSection } from '../../../features/notifications/push-section.tsx';
import { PushSubscriptionsSection } from '../../../features/notifications/push-subscriptions-section.tsx';
import { QuietHoursSection } from '../../../features/notifications/quiet-hours-section.tsx';
import { TelegramSection } from '../../../features/telegram/telegram-section.tsx';
import { getRequestLocale } from '../../../i18n/request-locale.ts';
import { appName } from '../../../lib/app-name.ts';

export const generateMetadata = async (): Promise<Metadata> => {
  const locale = await getRequestLocale();
  return { title: `${getDictionary(locale).settings.notifications.title} · ${appName}` };
};

const NotificationsPage = async () => {
  const locale = await getRequestLocale();
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">
      <h1 className="text-xl font-bold">{getDictionary(locale).settings.notifications.title}</h1>
      <PushSection locale={locale} />
      <PushSubscriptionsSection locale={locale} />
      <TelegramSection locale={locale} />
      <ChannelMatrixSection locale={locale} />
      <QuietHoursSection locale={locale} />
    </main>
  );
};

export default NotificationsPage;
