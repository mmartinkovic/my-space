/** Source of every app icon and the SVG favicon (DESIGN.md §6). Paths are relative to `public/`. */
export const iconSourcePath = '/icons/icon.svg';

/** PNG app icons rendered from `iconSourcePath` by `pnpm --filter @projectu/web icons`. */
export const appIcons = {
  standard192: { path: '/icons/icon-192.png', size: 192 },
  standard512: { path: '/icons/icon-512.png', size: 512 },
  appleTouch: { path: '/icons/apple-touch-icon.png', size: 180 },
} as const;

/** The `sizes` value of a square icon (`192x192`). */
export const squareIconSizes = (size: number) => `${String(size)}x${String(size)}`;
