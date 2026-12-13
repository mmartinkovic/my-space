'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isPublicPage } from '../auth/page-access.ts';
import { isActivePath, type NavItem } from './nav-items.ts';

type AppNavProps = {
  readonly locale: Locale;
  readonly items: readonly NavItem[];
};

/**
 * Main navigation: a bottom bar on phones, a side rail from the `md` breakpoint. It comes first
 * in the DOM and moves to the bottom visually on phones. Renders nothing while no item is enabled
 * and on the pages that work without a session, where every link would lead back to the login.
 */
export const AppNav = ({ locale, items }: AppNavProps) => {
  const pathname = usePathname();
  const enabledItems = items.filter((item) => item.enabled);
  if (enabledItems.length === 0 || isPublicPage(pathname)) return null;

  const labels = getDictionary(locale).nav;
  return (
    <nav className="sticky bottom-0 z-10 order-last border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:top-0 md:order-first md:h-dvh md:w-56 md:shrink-0 md:border-t-0 md:border-r md:pb-0">
      <ul className="flex overflow-x-auto md:flex-col md:gap-1 md:p-3">
        {enabledItems.map((item) => {
          const active = isActivePath(pathname, item.href);
          return (
            <li key={item.key} className="flex-1 md:flex-none">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-11 min-w-16 items-center justify-center px-2 text-xs font-semibold transition-colors md:justify-start md:rounded-md md:px-3 md:text-base ${active ? 'text-accent' : 'text-muted hover:text-text'}`}
              >
                {labels[item.key]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
