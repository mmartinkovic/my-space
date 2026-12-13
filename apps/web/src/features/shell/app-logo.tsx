/** Mark bounding box inside the 100 × 100 logo grid (DESIGN.md §6). */
const markBox = { viewBox: '16 26 68 48', width: 68, height: 48 } as const;

type AppLogoProps = { height: number };

/**
 * The "m." mark, inlined so it takes the page's `text` and `accent` tokens. iOS does not
 * reliably apply `prefers-color-scheme` inside an SVG loaded through `<img>`, which left a
 * dark *m* on the dark background.
 */
export const AppLogo = ({ height }: AppLogoProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox={markBox.viewBox}
    width={Math.round((height * markBox.width) / markBox.height)}
    height={height}
    aria-hidden="true"
  >
    <path
      className="stroke-text"
      d="M23 66 V44 a10 10 0 0 1 20 0 V66 M43 44 a10 10 0 0 1 20 0 V66"
      fill="none"
      strokeWidth={8}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle className="fill-accent" cx={75} cy={62} r={5.5} />
  </svg>
);
