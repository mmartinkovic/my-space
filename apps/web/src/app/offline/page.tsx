import { getDictionary } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import { getRequestLocale } from '../../i18n/request-locale.ts';
import { appName } from '../../lib/app-name.ts';

export const generateMetadata = async (): Promise<Metadata> => {
  const locale = await getRequestLocale();
  return { title: `${getDictionary(locale).pwa.offline.title} · ${appName}` };
};

/**
 * Cached by the service worker and shown at the address that could not be loaded. The empty `href`
 * is that address, so the link tries it again, even without JavaScript.
 */
const OfflinePage = async () => {
  const locale = await getRequestLocale();
  const texts = getDictionary(locale).pwa.offline;
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 px-4 py-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-bold">{texts.title}</h1>
        <p className="text-muted">{texts.intro}</p>
      </div>
      <a
        href=""
        className="flex min-h-11 items-center justify-center rounded-md bg-fill px-4 font-semibold text-on-fill"
      >
        {texts.retry}
      </a>
    </main>
  );
};

export default OfflinePage;
