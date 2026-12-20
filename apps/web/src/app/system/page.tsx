import { getDictionary } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import { NotificationsSection } from '../../features/system/notifications-section.tsx';
import { SystemSummaryView } from '../../features/system/system-summary-view.tsx';
import { getRequestLocale } from '../../i18n/request-locale.ts';
import { appName } from '../../lib/app-name.ts';

export const generateMetadata = async (): Promise<Metadata> => {
  const locale = await getRequestLocale();
  return { title: `${getDictionary(locale).system.title} · ${appName}` };
};

const SystemPage = async () => {
  const locale = await getRequestLocale();
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">
      <h1 className="text-xl font-bold">{getDictionary(locale).system.title}</h1>
      <SystemSummaryView locale={locale} />
      <NotificationsSection locale={locale} />
    </main>
  );
};

export default SystemPage;
