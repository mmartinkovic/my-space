import { getDictionary } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import { BackLink } from '../../../features/shell/back-link.tsx';
import { EncodersForm } from '../../../features/tools/encoders/encoders-form.tsx';
import { getRequestLocale } from '../../../i18n/request-locale.ts';
import { appName } from '../../../lib/app-name.ts';

export const generateMetadata = async (): Promise<Metadata> => {
  const locale = await getRequestLocale();
  return { title: `${getDictionary(locale).tools.encoders.title} · ${appName}` };
};

const EncodersPage = async () => {
  const locale = await getRequestLocale();
  const { nav, tools } = getDictionary(locale);
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">
      <div className="flex flex-col gap-2">
        <BackLink href="/tools" label={nav.tools} />
        <h1 className="text-xl font-bold">{tools.encoders.title}</h1>
      </div>
      <EncodersForm locale={locale} />
    </main>
  );
};

export default EncodersPage;
