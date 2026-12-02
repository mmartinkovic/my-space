import { offlinePath } from '../pwa/paths.ts';

/**
 * Session cookie set by the backend (`apps/backend/src/plugins/auth.ts`). The web app only checks
 * that it is there; whether the session is valid is decided by the backend.
 */
export const sessionCookieName = '__Host-session';

export const loginPath = '/login';

/**
 * Pages that work without a session: the ways to get one, and the offline page, which the service
 * worker may cache before the first sign-in.
 */
const publicPagePaths: readonly string[] = [loginPath, '/setup', '/recovery', offlinePath];

export const isPublicPage = (pathname: string): boolean => publicPagePaths.includes(pathname);
