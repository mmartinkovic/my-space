// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppNav } from './app-nav.tsx';
import type { NavItem } from './nav-items.ts';

const usePathname = vi.hoisted(() => vi.fn<() => string>());
vi.mock('next/navigation', () => ({ usePathname }));

beforeEach(() => {
  usePathname.mockReturnValue('/inbox/42');
});

afterEach(cleanup);

const items: readonly NavItem[] = [
  { key: 'dashboard', href: '/', enabled: true },
  { key: 'calendar', href: '/calendar', enabled: false },
  { key: 'inbox', href: '/inbox', enabled: true },
  { key: 'settings', href: '/settings', enabled: false },
];

describe('AppNav', () => {
  it.each([
    { locale: 'sk', labels: ['Prehľad', 'Schránka'], active: 'Schránka' },
    { locale: 'en', labels: ['Dashboard', 'Inbox'], active: 'Inbox' },
  ] as const)('renders only enabled items in $locale', ({ locale, labels, active }) => {
    render(<AppNav locale={locale} items={items} />);

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(labels);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/inbox']);
    expect(screen.getByRole('link', { current: 'page' }).textContent).toBe(active);
  });

  it.each(['/login', '/setup', '/recovery', '/offline'])('renders nothing on %s', (pathname) => {
    usePathname.mockReturnValue(pathname);
    render(<AppNav locale="sk" items={items} />);

    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('renders nothing while no item is enabled', () => {
    const disabled = items.map((item) => ({ ...item, enabled: false }));
    const { container } = render(<AppNav locale="sk" items={disabled} />);

    expect(screen.queryByRole('navigation')).toBeNull();
    expect(container.childElementCount).toBe(0);
  });
});
