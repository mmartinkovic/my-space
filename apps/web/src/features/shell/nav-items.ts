import type { Dictionary } from '@projectu/core-i18n';

export type NavKey = keyof Dictionary['nav'];

export type NavItem = {
  readonly key: NavKey;
  readonly href: string;
  readonly enabled: boolean;
};

/**
 * Main navigation in display order. Every item stays disabled until its feature's page ships;
 * the subtask that adds the page flips `enabled`.
 */
export const navItems: readonly NavItem[] = [
  { key: 'dashboard', href: '/', enabled: false },
  { key: 'calendar', href: '/calendar', enabled: false },
  { key: 'school', href: '/school', enabled: false },
  { key: 'inbox', href: '/inbox', enabled: false },
  { key: 'budget', href: '/budget', enabled: false },
  { key: 'f1', href: '/f1', enabled: false },
  { key: 'tools', href: '/tools', enabled: false },
  { key: 'settings', href: '/settings', enabled: false },
];

/** Whether `pathname` belongs to the section at `href`; the root only matches itself. */
export const isActivePath = (pathname: string, href: string): boolean =>
  href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
