import { getDictionary } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import { LoginForm } from '../../features/auth/login-form.tsx';
import { getRequestLocale } from '../../i18n/request-locale.ts';
import { appName } from '../../lib/app-name.ts';

export const generateMetadata = async (): Promise<Metadata> => {
  const locale = await getRequestLocale();
  return { title: `${getDictionary(locale).auth.login.title} · ${appName}` };
};

const LoginPage = async () => {
  const locale = await getRequestLocale();
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 px-4 py-12">
      <h1 className="text-xl font-bold">{getDictionary(locale).auth.login.title}</h1>
      <LoginForm locale={locale} />
    </main>
  );
};

export default LoginPage;
