import { defaultLocale } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { appName } from '../lib/app-name.ts';
import './globals.css';

type RootLayoutProps = { readonly children: ReactNode };

export const metadata: Metadata = { title: appName };

const RootLayout = ({ children }: RootLayoutProps) => (
  <html lang={defaultLocale}>
    <body className="min-h-dvh antialiased">{children}</body>
  </html>
);

export default RootLayout;
