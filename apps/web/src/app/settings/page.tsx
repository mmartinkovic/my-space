import { getDictionary } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import Link from 'next/link';
import { BackLink } from '../../features/shell/back-link.tsx';
import { getRequestLocale } from '../../i18n/request-locale.ts';
import { appName } from '../../lib/app-name.ts';

export const generateMetadata = async (): Promise<Metadata> => {
  const locale = await getRequestLocale();
  return { title: `${getDictionary(locale).nav.settings} · ${appName}` };
};

/** The settings pages that exist so far; the installed app has no address bar to open them by URL. */
const SettingsPage = async () => {
  const { nav, settings, auth, system } = getDictionary(await getRequestLocale());
  const pages = [
    { href: '/settings/notifications', title: settings.notifications.title },
    { href: '/settings/security', title: auth.security.title },
    { href: '/system', title: system.title },
  ];
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">
      <div className="flex flex-col gap-2">
        <BackLink href="/" label={nav.dashboard} />
        <h1 className="text-xl font-bold">{nav.settings}</h1>
      </div>
      <ul className="flex flex-col divide-y divide-border border-y border-border">
        {pages.map(({ href, title }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-11 items-center py-3 font-semibold">
              {title}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
};

export default SettingsPage;
