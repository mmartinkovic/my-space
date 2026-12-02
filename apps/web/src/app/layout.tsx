import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ServiceWorkerRegistration } from '../features/pwa/service-worker-registration.tsx';
import { AppShell } from '../features/shell/app-shell.tsx';
import { getRequestLocale } from '../i18n/request-locale.ts';
import { appIcons, iconSourcePath, squareIconSizes } from '../lib/app-icons.ts';
import { appName } from '../lib/app-name.ts';
import { themeColors } from '../lib/browser-colors.ts';
import { QueryProvider } from '../providers/query-provider.tsx';
import './globals.css';

type RootLayoutProps = { readonly children: ReactNode };

export const metadata: Metadata = {
  title: appName,
  icons: {
    icon: [{ url: iconSourcePath, type: 'image/svg+xml' }],
    apple: [{ url: appIcons.appleTouch.path, sizes: squareIconSizes(appIcons.appleTouch.size) }],
  },
  appleWebApp: { title: appName },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: themeColors.light },
    { media: '(prefers-color-scheme: dark)', color: themeColors.dark },
  ],
};

const RootLayout = async ({ children }: RootLayoutProps) => {
  const locale = await getRequestLocale();
  return (
    <html lang={locale}>
      <body className="min-h-dvh antialiased">
        <QueryProvider>
          <AppShell locale={locale}>{children}</AppShell>
        </QueryProvider>
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
};

export default RootLayout;
