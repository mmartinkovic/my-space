import type { MetadataRoute } from 'next';
import { appIcons, squareIconSizes } from '../lib/app-icons.ts';
import { appName } from '../lib/app-name.ts';
import { manifestColor } from '../lib/browser-colors.ts';

const pngIcon = (
  icon: (typeof appIcons)[keyof typeof appIcons],
  purpose: 'any' | 'maskable',
): NonNullable<MetadataRoute.Manifest['icons']>[number] => ({
  src: icon.path,
  sizes: squareIconSizes(icon.size),
  type: 'image/png',
  purpose,
});

// `display: standalone` is what makes Web Push available on iOS (DATA-SOURCES.md §7).
// The 512 icon doubles as the maskable one: `icon.svg` is full-bleed and the mark stays
// inside the 40-radius safe zone (DESIGN.md §6), so a separate maskable file would be identical.
const manifest = (): MetadataRoute.Manifest => ({
  id: '/',
  name: appName,
  short_name: appName,
  start_url: '/',
  scope: '/',
  display: 'standalone',
  theme_color: manifestColor,
  background_color: manifestColor,
  icons: [
    pngIcon(appIcons.standard192, 'any'),
    pngIcon(appIcons.standard512, 'any'),
    pngIcon(appIcons.standard512, 'maskable'),
  ],
});

export default manifest;
