import { NextResponse, type NextRequest } from 'next/server';
import { isPublicPage, loginPath, sessionCookieName } from './features/auth/page-access.ts';
import { serviceWorkerPath } from './features/pwa/paths.ts';
import { buildContentSecurityPolicy, createNonce } from './lib/csp.ts';

/**
 * Sends visitors without a session cookie to the login page and sets the CSP on every other page.
 * The cookie is only checked for presence: pages are rendered without data, and the backend
 * authenticates every API request (SECURITY.md §4).
 *
 * Next.js reads the nonce from the request's Content-Security-Policy header and puts it on
 * its own scripts; the response header is what the browser enforces.
 */
export const proxy = (request: NextRequest): NextResponse => {
  if (request.nextUrl.pathname === serviceWorkerPath) {
    // Browsers must always revalidate the script, or a new build would not reach them.
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return response;
  }
  if (!isPublicPage(request.nextUrl.pathname) && !request.cookies.has(sessionCookieName)) {
    return NextResponse.redirect(new URL(loginPath, request.url));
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
      // The manifest must stay out: browsers fetch it without cookies, so it would be redirected.
      source: '/((?!api/|_next/static/|_next/image|icons/|favicon|manifest\\.webmanifest$).*)',
      // Link prefetches return RSC payloads, not documents.
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
