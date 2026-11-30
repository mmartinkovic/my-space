import type { FastifyInstance } from 'fastify';
import { AppError } from '../errors.ts';

type OriginExemptRoute = { readonly method: 'POST'; readonly url: string };

/**
 * State-changing routes that skip the Origin check (SECURITY.md §2 T2). Only server-to-server
 * callers that never send cookies and authenticate by other means belong here.
 */
export const originExemptRoutes = [
  // Called by Telegram's servers (no Origin header); authenticated by the secret header.
  { method: 'POST', url: '/api/telegram/webhook' },
] as const satisfies readonly OriginExemptRoute[];

/** Methods that never change state, so cross-site requests with them are harmless. */
const safeMethods: ReadonlySet<string> = new Set(['GET', 'HEAD']);

/** `url` is the matched route pattern; `undefined` when no route matched. */
const isOriginExempt = ({
  method,
  url,
}: {
  readonly method: string;
  readonly url: string | undefined;
}): boolean => originExemptRoutes.some((route) => route.method === method && route.url === url);

export type CsrfOriginOptions = {
  /** `APP_ORIGIN`: the only origin allowed to send state-changing requests. */
  readonly appOrigin: string;
};

/**
 * CSRF defence on top of the `SameSite=Lax` cookie (SECURITY.md §2 T2):
 * - every request except GET/HEAD must carry `Origin: <APP_ORIGIN>`, otherwise 403. Browsers
 *   send `Origin` on every such request, so only foreign pages and non-browser clients fail;
 * - bodies are JSON only. Removing Fastify's default `text/plain` parser leaves `application/json`
 *   as the only parser, so any other content type a cross-site `<form>` can send gets 415.
 * Registered on the root instance before the auth hook, so foreign requests never reach the
 * session lookup.
 */
export const registerCsrfOrigin = (
  app: FastifyInstance,
  { appOrigin }: CsrfOriginOptions,
): void => {
  app.removeContentTypeParser('text/plain');
  app.addHook('onRequest', (request, _reply, done) => {
    if (
      safeMethods.has(request.method) ||
      isOriginExempt({ method: request.method, url: request.routeOptions.url }) ||
      request.headers.origin === appOrigin
    ) {
      done();
      return;
    }
    request.log.info({ origin: request.headers.origin ?? null }, 'request origin rejected');
    done(
      new AppError({
        kind: 'forbidden',
        code: 'origin-mismatch',
        message: 'Cross-origin request rejected',
      }),
    );
  });
};
