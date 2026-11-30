import type { Locale } from '@projectu/core-schemas';
import type { ReactNode } from 'react';
import { AppNav } from './app-nav.tsx';
import { navItems } from './nav-items.ts';

type AppShellProps = {
  readonly locale: Locale;
  readonly children: ReactNode;
};

/** Page frame: navigation beside (desktop) or below (phone) the page content. */
export const AppShell = ({ locale, children }: AppShellProps) => (
  <div className="flex min-h-dvh flex-col md:flex-row">
    <AppNav locale={locale} items={navItems} />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);
