import { describe, expect, it } from 'vitest';
import { isActivePath, navItems } from './nav-items.ts';

describe('isActivePath', () => {
  it.each([
    { pathname: '/', href: '/', active: true },
    { pathname: '/inbox', href: '/', active: false },
    { pathname: '/inbox', href: '/inbox', active: true },
    { pathname: '/inbox/42', href: '/inbox', active: true },
    { pathname: '/inboxes', href: '/inbox', active: false },
    { pathname: '/', href: '/inbox', active: false },
  ])('$pathname in $href → $active', ({ pathname, href, active }) => {
    expect(isActivePath(pathname, href)).toBe(active);
  });
});

describe('navItems', () => {
  it('enables only the items whose feature has shipped', () => {
    expect(navItems.filter((item) => item.enabled).map((item) => item.key)).toEqual([
      'school',
      'tools',
      'settings',
    ]);
  });

  it('has unique keys and hrefs', () => {
    expect(new Set(navItems.map((item) => item.key)).size).toBe(navItems.length);
    expect(new Set(navItems.map((item) => item.href)).size).toBe(navItems.length);
  });
});
