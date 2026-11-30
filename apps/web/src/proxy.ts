import { NextResponse, type NextRequest } from 'next/server';
import { buildContentSecurityPolicy, createNonce } from './lib/csp.ts';

/** Path of the service worker script (P0-08b); browsers must always revalidate it. */
export const serviceWorkerPath = '/sw.js';

/**
 * Next.js reads the nonce from the request's Content-Security-Policy header and puts it on
 * its own scripts; the response header is what the browser enforces.
 */
export const proxy = (request: NextRequest): NextResponse => {
  if (request.nextUrl.pathname === serviceWorkerPath) {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return response;
  }
  const contentSecurityPolicy = buildContentSecurityPolicy({
    nonce: createNonce(),
    allowEval: process.env.NODE_ENV === 'development',
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', contentSecurityPolicy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', contentSecurityPolicy);
  return response;
};

export const config = {
  matcher: [
    {
      // Pages and the service worker; API responses, build assets and icons need no CSP.
      source: '/((?!api/|_next/static/|_next/image|icons/|favicon).*)',
      // Link prefetches return RSC payloads, not documents.
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
