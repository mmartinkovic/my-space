// The service worker served at `/sw.js` (ARCHITECTURE.md §7). `features/pwa/service-worker-script.ts`
// strips the types and puts the three constants below in front, so this file must stay a single
// classic script: no imports, no exports.
declare const self: ServiceWorkerGlobalScope;
/** Changes with every build: a new script makes browsers install the new worker. */
declare const buildVersion: string;
declare const offlinePath: string;
declare const appName: string;

const cacheName = `app-shell-${buildVersion}`;

/** Build assets and icons the offline page links to; together they are the app shell. */
const shellAssetPattern = /(?:src|href)="(\/(?:_next\/static|icons)\/[^"]+)"/gu;

const shellAssetsOf = (html: string): readonly string[] => [
  ...new Set([...html.matchAll(shellAssetPattern)].flatMap(([, path]) => path ?? [])),
];

const cacheAppShell = async () => {
  // A redirected response cannot answer a navigation, so a redirect must fail the installation.
  const page = await fetch(offlinePath, { cache: 'reload', redirect: 'error' });
  if (!page.ok) {
    throw new Error(`Offline page answered ${String(page.status)}`);
  }
  const assets = shellAssetsOf(await page.clone().text());
  const cache = await caches.open(cacheName);
  await cache.addAll([...assets]);
  await cache.put(offlinePath, page);
};

const deleteOldCaches = async () => {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name !== cacheName).map((name) => caches.delete(name)));
};

/** The network always wins; the cache only answers when the server cannot be reached. */
const fetchWithFallback = async (request: Request, cachedPath: string): Promise<Response> => {
  try {
    return await fetch(request);
  } catch (error: unknown) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(cachedPath);
    if (cached === undefined) {
      throw new Error(`No connection and nothing cached for ${cachedPath}`, { cause: error });
    }
    return cached;
  }
};

const isShellAsset = (url: URL): boolean =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/'));

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const textOr = (value: unknown, fallback: string): string =>
  typeof value === 'string' && value !== '' ? value : fallback;

const parsePush = (data: PushMessageData): unknown => {
  try {
    return data.json();
  } catch {
    // Not silent: `showPush` still shows a notification, only without the text.
    return undefined;
  }
};

/**
 * Shows a push message of `buildPushPayload` (`core-domain`). Something is always shown, whatever
 * the message contains: iOS revokes the subscription of an app that stays silent.
 */
const showPush = async (data: PushMessageData): Promise<void> => {
  const message = parsePush(data);
  const payload = isRecord(message) ? message : {};
  const notification = isRecord(payload['notification']) ? payload['notification'] : {};
  await self.registration.showNotification(textOr(notification['title'], appName), {
    body: textOr(notification['body'], ''),
    lang: textOr(notification['lang'], ''),
    data: notification['data'],
  });
  const badge = payload['app_badge'];
  if (typeof badge === 'number' && 'setAppBadge' in self.navigator) {
    await self.navigator.setAppBadge(badge);
  }
};

/** The page a tap on the notification opens; anything outside this app opens its start page. */
const tapTargetOf = (data: unknown): string => {
  const start = new URL('/', self.location.origin).href;
  const url = isRecord(data) ? textOr(data['navigate'], start) : start;
  return URL.canParse(url) && new URL(url).origin === self.location.origin ? url : start;
};

/** Reuses a window of the app that is already open, so taps do not pile up tabs. */
const openApp = async (url: string): Promise<void> => {
  const [openWindow] = await self.clients.matchAll({ type: 'window' });
  if (openWindow === undefined) {
    await self.clients.openWindow(url);
    return;
  }
  const focused = await openWindow.focus();
  await focused.navigate(url);
};

self.addEventListener('install', (event) => {
  event.waitUntil(cacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(deleteOldCaches().then(() => self.clients.claim()));
});

// Everything else, the API above all, is left to the browser.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') {
    event.respondWith(fetchWithFallback(request, offlinePath));
    return;
  }
  const url = new URL(request.url);
  if (isShellAsset(url)) {
    event.respondWith(fetchWithFallback(request, `${url.pathname}${url.search}`));
  }
});

self.addEventListener('push', (event) => {
  // iOS 18.4+ has read our declarative message itself: the event carries no data and the browser
  // shows the notification and opens its page on a tap (DATA-SOURCES.md §7).
  if (event.data === null) return;
  event.waitUntil(showPush(event.data));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openApp(tapTargetOf(event.notification.data)));
});
