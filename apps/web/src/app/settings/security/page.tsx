import { getDictionary } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import { AuthEventsSection } from '../../../features/auth/auth-events-section.tsx';
import { PasskeysSection } from '../../../features/auth/passkeys-section.tsx';
import { RecoveryCodesSection } from '../../../features/auth/recovery-codes-section.tsx';
import { SessionsSection } from '../../../features/auth/sessions-section.tsx';
import { SignOutSection } from '../../../features/auth/sign-out-section.tsx';
import { getRequestLocale } from '../../../i18n/request-locale.ts';
import { appName } from '../../../lib/app-name.ts';

export const generateMetadata = async (): Promise<Metadata> => {
  const locale = await getRequestLocale();
  return { title: `${getDictionary(locale).auth.security.title} · ${appName}` };
};

const SecurityPage = async () => {
  const locale = await getRequestLocale();
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">
      <h1 className="text-xl font-bold">{getDictionary(locale).auth.security.title}</h1>
      <PasskeysSection locale={locale} />
      <RecoveryCodesSection locale={locale} />
      <SessionsSection locale={locale} />
      <SignOutSection locale={locale} />
      <AuthEventsSection locale={locale} />
    </main>
  );
};

export default SecurityPage;
