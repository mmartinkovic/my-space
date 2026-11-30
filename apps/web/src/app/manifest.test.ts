import { describe, expect, it } from 'vitest';
import manifest from './manifest.ts';

describe('web app manifest', () => {
  const result = manifest();

  it('installs as a standalone app rooted at /', () => {
    expect(result).toMatchObject({
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    });
  });

  it('uses the product name and the icon background as theme and splash colour', () => {
    expect(result).toMatchObject({
      name: 'My Space',
      short_name: 'My Space',
      theme_color: '#121111',
      background_color: '#121111',
    });
  });

  it('lists the 192 and 512 PNG icons and a maskable 512', () => {
    expect(result.icons).toEqual([
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ]);
  });
});
