import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { buildServiceWorkerScript } from './service-worker-script.ts';

const origin = 'https://app.test';

const offlineHtml = [
  '<link rel="stylesheet" href="/_next/static/app.css"/>',
  '<link rel="icon" href="/icons/icon.svg"/>',
  '<script src="/_next/static/main.js" async=""></script>',
  '<script src="/_next/static/main.js" async=""></script>',
  '<a href="/settings">x</a>',
].join('');

type FakeRequest = { readonly url: string; readonly method: string; readonly mode: string };

type FakeEvent = {
  readonly request?: FakeRequest;
  readonly waitUntil: (work: Promise<unknown>) => void;
  readonly respondWith: (response: Promise<Response>) => void;
};

type CacheStorageContent = Map<string, Map<string, Response>>;

const pathOf = (input: string | FakeRequest): string =>
  typeof input === 'string' ? input : input.url.replace(origin, '');

/** A server with the offline page and its assets, which can be switched off. */
const createNetwork = () => {
  const state = { online: true, offlinePageStatus: 200 };
  const fetch = vi.fn((input: string | FakeRequest): Promise<Response> => {
    if (!state.online) return Promise.reject(new TypeError('Failed to fetch'));
    const path = pathOf(input);
    return Promise.resolve(
      path === '/offline'
        ? new Response(offlineHtml, { status: state.offlinePageStatus })
        : new Response(`network ${path}`),
    );
  });
  return { state, fetch };
};

const createCaches = (
  content: CacheStorageContent,
  fetch: (path: string) => Promise<Response>,
) => ({
  open: (name: string) => {
    const entries = content.get(name) ?? new Map<string, Response>();
    content.set(name, entries);
    return Promise.resolve({
      addAll: async (paths: readonly string[]) => {
        for (const path of paths) entries.set(path, await fetch(path));
      },
      put: (path: string, response: Response) => {
        entries.set(path, response);
        return Promise.resolve();
      },
      match: (path: string) => Promise.resolve(entries.get(path)?.clone()),
    });
  },
  keys: () => Promise.resolve([...content.keys()]),
  delete: (name: string) => Promise.resolve(content.delete(name)),
});

/** Runs the generated script like a browser would, with a fake network and cache storage. */
const startWorker = async ({
  version = 'v1',
  cacheContent = new Map(),
}: { version?: string; cacheContent?: CacheStorageContent } = {}) => {
  const network = createNetwork();
  const listeners = new Map<string, (event: FakeEvent) => void>();
  const skipWaiting = vi.fn(() => Promise.resolve());
  const claim = vi.fn(() => Promise.resolve());
  runInNewContext(await buildServiceWorkerScript(version), {
    self: {
      location: { origin },
      skipWaiting,
      clients: { claim },
      addEventListener: (type: string, listener: (event: FakeEvent) => void) => {
        listeners.set(type, listener);
      },
    },
    caches: createCaches(cacheContent, network.fetch),
    fetch: network.fetch,
    URL,
  });

  const dispatch = (type: string, request?: FakeRequest) => {
    const work: Promise<unknown>[] = [];
    const responses: Promise<Response>[] = [];
    listeners.get(type)?.({
      ...(request === undefined ? {} : { request }),
      waitUntil: (promise) => work.push(promise),
      respondWith: (promise) => responses.push(promise),
    });
    return { done: Promise.all(work), response: responses[0] };
  };

  return {
    network,
    cacheContent,
    skipWaiting,
    claim,
    install: () => dispatch('install').done,
    activate: () => dispatch('activate').done,
    /** The worker's answer, or `undefined` when it leaves the request to the browser. */
    request: (path: string, { method = 'GET', mode = 'cors' } = {}) =>
      dispatch('fetch', { url: path.startsWith('/') ? `${origin}${path}` : path, method, mode })
        .response,
  };
};

describe('service worker installation', () => {
  it('caches only the offline page and the assets it links to', async () => {
    const worker = await startWorker();
    await worker.install();

    expect([...worker.cacheContent.keys()]).toEqual(['app-shell-v1']);
    expect([...(worker.cacheContent.get('app-shell-v1')?.keys() ?? [])].sort()).toEqual([
      '/_next/static/app.css',
      '/_next/static/main.js',
      '/icons/icon.svg',
      '/offline',
    ]);
    expect(worker.skipWaiting).toHaveBeenCalledOnce();
  });

  it('fails when the offline page is not available, so the previous worker stays', async () => {
    const worker = await startWorker();
    worker.network.state.offlinePageStatus = 500;

    await expect(worker.install()).rejects.toThrow('Offline page answered 500');
    expect(worker.skipWaiting).not.toHaveBeenCalled();
  });

  it('deletes the caches of previous builds when it takes over', async () => {
    const worker = await startWorker({
      version: 'v2',
      cacheContent: new Map([['app-shell-v1', new Map<string, Response>()]]),
    });
    await worker.install();
    await worker.activate();

    expect([...worker.cacheContent.keys()]).toEqual(['app-shell-v2']);
    expect(worker.claim).toHaveBeenCalledOnce();
  });
});

describe('service worker requests', () => {
  it('loads pages from the network and stores none of them', async () => {
    const worker = await startWorker();
    await worker.install();
    const response = await worker.request('/settings/security', { mode: 'navigate' });

    expect(await response?.text()).toBe('network /settings/security');
    expect(worker.cacheContent.get('app-shell-v1')?.has('/settings/security')).toBe(false);
  });

  it('answers with the offline page and its assets when the server is unreachable', async () => {
    const worker = await startWorker();
    await worker.install();
    worker.network.state.online = false;

    const page = await worker.request('/settings/security', { mode: 'navigate' });
    const asset = await worker.request('/_next/static/main.js');
    expect(await page?.text()).toBe(offlineHtml);
    expect(await asset?.text()).toBe('network /_next/static/main.js');
  });

  it('fails for an asset that is neither reachable nor cached', async () => {
    const worker = await startWorker();
    await worker.install();
    worker.network.state.online = false;

    await expect(worker.request('/_next/static/other.js')).rejects.toThrow(
      'nothing cached for /_next/static/other.js',
    );
  });

  it.each([
    { path: '/api/auth/sessions' },
    { path: '/api/auth/logout', method: 'POST' },
    { path: '/manifest.webmanifest' },
    { path: 'https://dns.google/_next/static/main.js' },
  ])('leaves $path to the browser', async ({ path, method }) => {
    const worker = await startWorker();
    await worker.install();

    expect(worker.request(path, method === undefined ? {} : { method })).toBeUndefined();
  });
});
