import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getRequestLocale } from '../i18n/request-locale.ts';
import { appName } from '../lib/app-name.ts';
import { QueryProvider } from '../providers/query-provider.tsx';
import './globals.css';

type RootLayoutProps = { readonly children: ReactNode };

export const metadata: Metadata = { title: appName };

const RootLayout = async ({ children }: RootLayoutProps) => {
  const locale = await getRequestLocale();
  return (
    <html lang={locale}>
      <body className="min-h-dvh antialiased">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
};

export default RootLayout;
