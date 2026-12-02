/**
 * Session cookie set by the backend (`apps/backend/src/plugins/auth.ts`). The web app only checks
 * that it is there; whether the session is valid is decided by the backend.
 */
export const sessionCookieName = '__Host-session';

export const loginPath = '/login';

/** Pages that work without a session: they are the ways to get one. */
const publicPagePaths: readonly string[] = [loginPath, '/setup', '/recovery'];

export const isPublicPage = (pathname: string): boolean => publicPagePaths.includes(pathname);
