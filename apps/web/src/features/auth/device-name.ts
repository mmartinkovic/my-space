type Token = { readonly name: string; readonly pattern: RegExp };

/**
 * The first match wins, so the order matters: Chromium-based browsers also send `Chrome/`, and
 * nearly every browser sends `Safari/`. Safari is the one left that sends it with `Version/`.
 */
const browsers: readonly Token[] = [
  { name: 'Edge', pattern: /\b(?:Edg|EdgA|EdgiOS)\// },
  { name: 'Opera', pattern: /\bOPR\// },
  { name: 'Samsung Internet', pattern: /\bSamsungBrowser\// },
  { name: 'Firefox', pattern: /\b(?:Firefox|FxiOS)\// },
  { name: 'Chrome', pattern: /\b(?:Chrome|CriOS)\// },
  { name: 'Safari', pattern: /\bVersion\/.*\bSafari\// },
];

/** The first match wins: Android also sends `Linux`. An iPad in desktop mode claims to be a Mac. */
const systems: readonly Token[] = [
  { name: 'iPhone', pattern: /\biPhone\b/ },
  { name: 'iPad', pattern: /\biPad\b/ },
  { name: 'Android', pattern: /\bAndroid\b/ },
  { name: 'Windows', pattern: /\bWindows NT\b/ },
  { name: 'ChromeOS', pattern: /\bCrOS\b/ },
  { name: 'macOS', pattern: /\bMacintosh\b/ },
  { name: 'Linux', pattern: /\bLinux\b/ },
];

const firstMatch = (tokens: readonly Token[], userAgent: string) =>
  tokens.find(({ pattern }) => pattern.test(userAgent))?.name;

/**
 * Short name of the device behind a stored user agent, e.g. "Chrome · Windows". Only the recognised
 * part is named: the app on the iPhone Home Screen sends no browser and is an "iPhone". A user agent
 * with neither part is returned unchanged. Display only, because clients choose their user agent.
 */
export const deviceName = (userAgent: string): string => {
  const recognised = [firstMatch(browsers, userAgent), firstMatch(systems, userAgent)].filter(
    (name) => name !== undefined,
  );
  return recognised.length === 0 ? userAgent : recognised.join(' · ');
};
