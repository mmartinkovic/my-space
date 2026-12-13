/** What decides whether a browser can subscribe to Web Push. */
export type PushEnvironment = {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
  /** The page runs as an installed app (`display-mode: standalone`), not in a browser tab. */
  readonly standalone: boolean;
  /** The browser has service workers, the Push API and the Notifications API. */
  readonly hasPushApis: boolean;
};

export type PushSupport = 'supported' | 'needs-installed-app' | 'unsupported';

/** An iPad asking for desktop sites calls itself a Mac, but no Mac has a touch screen. */
const isIos = ({ userAgent, maxTouchPoints }: PushEnvironment): boolean =>
  /\b(?:iPhone|iPad|iPod)\b/.test(userAgent) ||
  (/\bMacintosh\b/.test(userAgent) && maxTouchPoints > 1);

/**
 * iOS and iPadOS give Web Push only to Home Screen web apps (DATA-SOURCES.md §7). That rule comes
 * first, because a browser tab there may not have the push APIs at all.
 */
export const pushSupport = (environment: PushEnvironment): PushSupport => {
  if (isIos(environment) && !environment.standalone) return 'needs-installed-app';
  return environment.hasPushApis ? 'supported' : 'unsupported';
};

export const readPushEnvironment = (): PushEnvironment => ({
  userAgent: navigator.userAgent,
  maxTouchPoints: navigator.maxTouchPoints,
  standalone: window.matchMedia('(display-mode: standalone)').matches,
  hasPushApis: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
});
