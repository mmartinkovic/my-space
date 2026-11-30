// Renders the PNG app icons from `public/icons/icon.svg` (DESIGN.md §6).
// Run after changing the logo: `pnpm --filter @projectu/web icons`; the PNGs are committed.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { appIcons, iconSourcePath } from '../src/lib/app-icons.ts';

const publicDir = new URL('../public/', import.meta.url);
const publicFile = (path: string) => fileURLToPath(new URL(`.${path}`, publicDir));

// `icon.svg` is 512 px wide; rendering it at twice that and scaling down keeps edges smooth.
const renderDensity = 144;

const source = await readFile(publicFile(iconSourcePath));

await Promise.all(
  Object.values(appIcons).map((icon) =>
    sharp(source, { density: renderDensity })
      .resize(icon.size, icon.size)
      // The source is fully opaque; iOS expects home-screen icons without an alpha channel.
      .removeAlpha()
      .png({ compressionLevel: 9 })
      .toFile(publicFile(icon.path)),
  ),
);
