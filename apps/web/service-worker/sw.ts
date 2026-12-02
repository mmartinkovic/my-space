// The service worker served at `/sw.js` (ARCHITECTURE.md §7). `features/pwa/service-worker-script.ts`
// strips the types and puts the two constants below in front, so this file must stay a single
// classic script: no imports, no exports.
declare const self: ServiceWorkerGlobalScope;
/** Changes with every build: a new script makes browsers install the new worker. */
declare const buildVersion: string;
declare const offlinePath: string;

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
