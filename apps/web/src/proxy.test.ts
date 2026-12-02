import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { serviceWorkerPath } from './features/pwa/paths.ts';
import { config, proxy } from './proxy.ts';

const noncePattern = /'nonce-([^']+)'/u;

const nonceOf = (policy: string | null): string | undefined => policy?.match(noncePattern)?.[1];

// NextResponse.next({ request }) forwards overridden request headers under this prefix.
const forwardedRequestHeader = (response: Response, name: string): string | null =>
  response.headers.get(`x-middleware-request-${name}`);

const pageRequest = (path: string, cookie = '__Host-session=token'): NextRequest =>
  new NextRequest(`http://localhost${path}`, { headers: { cookie } });

describe('proxy', () => {
  it('sets a nonce-based Content-Security-Policy on a page response', () => {
    const response = proxy(pageRequest('/'));
    const policy = response.headers.get('Content-Security-Policy');
    expect(policy).toContain("default-src 'self'");
    expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/u);
    expect(nonceOf(policy)).toBeTruthy();
  });

  it('passes the same policy to the page render so Next.js can apply the nonce', () => {
    const response = proxy(pageRequest('/'));
    expect(forwardedRequestHeader(response, 'content-security-policy')).toBe(
      response.headers.get('Content-Security-Policy'),
    );
  });

  it('uses a new nonce for every request', () => {
    const first = proxy(pageRequest('/'));
    const second = proxy(pageRequest('/'));
    expect(nonceOf(first.headers.get('Content-Security-Policy'))).not.toBe(
      nonceOf(second.headers.get('Content-Security-Policy')),
    );
  });

  it.each(['/', '/settings/security?tab=1', '/login/other', '/unknown'])(
    'redirects %s to the login page without a session cookie',
    (path) => {
      const response = proxy(pageRequest(path, 'other=1'));
      expect(response.status).toBe(307);
      expect(response.headers.get('Location')).toBe('http://localhost/login');
    },
  );

  it.each([
    { path: '/', cookie: '__Host-session=token' },
    { path: '/settings/security', cookie: '__Host-session=token' },
    { path: '/login', cookie: '__Host-session=token' },
    { path: '/login', cookie: '' },
    { path: '/setup', cookie: '' },
    { path: '/recovery', cookie: '' },
    { path: '/offline', cookie: '' },
  ])('renders $path with the cookie "$cookie"', ({ path, cookie }) => {
    const response = proxy(pageRequest(path, cookie));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('Location')).toBeNull();
    expect(response.headers.get('Content-Security-Policy')).not.toBeNull();
  });

  it('serves the service worker script uncached', () => {
    const response = proxy(new NextRequest(`http://localhost${serviceWorkerPath}`));
    expect(response.headers.get('Cache-Control')).toBe('no-cache, no-store, must-revalidate');
  });
});

describe('proxy matcher', () => {
  it.each([
    { url: '/', runs: true },
    { url: '/settings/security', runs: true },
    { url: serviceWorkerPath, runs: true },
    { url: '/api/health', runs: false },
    { url: '/_next/static/chunks/main.js', runs: false },
    { url: '/_next/image?url=%2Ficons%2Flogo.svg', runs: false },
    { url: '/icons/icon.svg', runs: false },
    { url: '/favicon.ico', runs: false },
    { url: '/manifest.webmanifest', runs: false },
  ])('runs on $url: $runs', ({ url, runs }) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(runs);
  });

  it.each([{ 'next-router-prefetch': '1' }, { purpose: 'prefetch' }])(
    'skips link prefetches (%o)',
    (headers) => {
      expect(unstable_doesMiddlewareMatch({ config, url: '/', headers })).toBe(false);
    },
  );
});
