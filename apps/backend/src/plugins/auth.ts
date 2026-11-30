import { fastifyCookie, type CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors.ts';
import type { SessionRow } from '../modules/auth/session.repository.ts';
import {
  fullSessionLifetimeMs,
  recoverySessionLifetimeMs,
  type SessionService,
} from '../modules/auth/session.service.ts';

export const sessionCookieName = '__Host-session';

type RouteRef = { readonly method: 'GET' | 'POST'; readonly url: string };

/**
 * Routes reachable without a session — the allowlist of SECURITY.md §4; change both together.
 * Entries are exact route patterns as registered with Fastify. Every other route, and every
 * unknown URL, requires a session: a full one, except on `recoverySessionRoutes`.
 */
export const publicRoutes = [
  { method: 'GET', url: '/api/health/live' },
  { method: 'GET', url: '/api/health/ready' },
  { method: 'POST', url: '/api/auth/setup/options' },
  { method: 'POST', url: '/api/auth/setup/verify' },
  { method: 'POST', url: '/api/auth/login/options' },
  { method: 'POST', url: '/api/auth/login/verify' },
  { method: 'POST', url: '/api/auth/recovery' },
  { method: 'POST', url: '/api/telegram/webhook' },
  { method: 'GET', url: '/api/push/vapid-public-key' },
] as const satisfies readonly RouteRef[];

/**
 * The only routes a `recovery` session reaches, and only a recovery session (SECURITY.md §2 (E1)):
 * registering the passkey that turns it into a full session.
 */
export const recoverySessionRoutes = [
  { method: 'POST', url: '/api/auth/recovery/passkey/options' },
  { method: 'POST', url: '/api/auth/recovery/passkey/verify' },
] as const satisfies readonly RouteRef[];

/** `url` is the matched route pattern; `undefined` when no route matched (404). */
type RequestRoute = { readonly method: string; readonly url: string | undefined };

const isListed = (routes: readonly RouteRef[], { method, url }: RequestRoute): boolean => {
  // Fastify answers HEAD with the GET handler, so HEAD is listed exactly when GET is.
  const effectiveMethod = method === 'HEAD' ? 'GET' : method;
  return routes.some((route) => route.method === effectiveMethod && route.url === url);
};

export const isPublicRoute = (route: RequestRoute): boolean => isListed(publicRoutes, route);

export const isRecoverySessionRoute = (route: RequestRoute): boolean =>
  isListed(recoverySessionRoutes, route);

/** Flags of the session cookie (ADR 0005); callers add `maxAge`. */
export const sessionCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const satisfies CookieSerializeOptions;

/** The session token of the request's cookie, if it carries one (not validated). */
export const readSessionToken = (request: FastifyRequest): string | undefined => {
  const header = request.headers.cookie;
  return header === undefined ? undefined : request.server.parseCookie(header)[sessionCookieName];
};

const setSessionCookie = (
  reply: FastifyReply,
  { token, lifetimeMs }: { readonly token: string; readonly lifetimeMs: number },
): void => {
  reply.header(
    'set-cookie',
    reply.server.serializeCookie(sessionCookieName, token, {
      ...sessionCookieOptions,
      maxAge: lifetimeMs / 1000,
    }),
  );
};

/** Sets the session cookie for a full session (30-day `Max-Age`, refreshed by sliding expiry). */
export const writeSessionCookie = (reply: FastifyReply, token: string): void => {
  setSessionCookie(reply, { token, lifetimeMs: fullSessionLifetimeMs });
};

/** Sets the session cookie for a recovery session; it lives exactly as long as the session. */
export const writeRecoverySessionCookie = (reply: FastifyReply, token: string): void => {
  setSessionCookie(reply, { token, lifetimeMs: recoverySessionLifetimeMs });
};

/** Tells the browser to drop the session cookie (logout). */
export const clearSessionCookie = (reply: FastifyReply): void => {
  reply.header(
    'set-cookie',
    reply.server.serializeCookie(sessionCookieName, '', { ...sessionCookieOptions, maxAge: 0 }),
  );
};

const authenticatedSessions = new WeakMap<FastifyRequest, SessionRow>();

/** The session the auth hook accepted for this request; protected route handlers call this. */
export const sessionOf = (request: FastifyRequest): SessionRow => {
  const session = authenticatedSessions.get(request);
  if (session === undefined) {
    throw new AppError({ kind: 'unauthorized', message: 'Authentication required' });
  }
  return session;
};

export type AuthOptions = { readonly sessions: SessionService };

/**
 * Global `onRequest` hook (SECURITY.md §4): every request needs a valid full session unless its
 * route is on the public allowlist; the recovery passkey routes need a recovery session instead.
 * Runs before body parsing, so anonymous bodies are never read. Registered on the root instance,
 * it covers all routes and the 404 handler.
 */
export const registerAuth = (app: FastifyInstance, { sessions }: AuthOptions): void => {
  // No parsing hook of its own: the plugin loads at `ready()`, so its hook would run after this
  // one. The hook below parses the header itself; the plugin provides parse/serialize helpers.
  app.register(fastifyCookie, { hook: false });
  app.addHook('onRequest', async (request, reply) => {
    const route = { method: request.method, url: request.routeOptions.url };
    if (isPublicRoute(route)) {
      return;
    }
    const token = readSessionToken(request);
    const authenticated = token === undefined ? undefined : await sessions.authenticate(token);
    if (token === undefined || authenticated === undefined) {
      throw new AppError({ kind: 'unauthorized', message: 'Authentication required' });
    }
    const requiredScope = isRecoverySessionRoute(route) ? 'recovery' : 'full';
    if (authenticated.session.scope !== requiredScope) {
      throw requiredScope === 'full'
        ? new AppError({
            kind: 'forbidden',
            code: 'recovery-session',
            message: 'A recovery session can only register a passkey',
          })
        : new AppError({
            kind: 'forbidden',
            code: 'recovery-session-required',
            message: 'Only a recovery session registers a passkey here',
          });
    }
    authenticatedSessions.set(request, authenticated.session);
    if (authenticated.renewed) {
      writeSessionCookie(reply, token);
    }
  });
};
