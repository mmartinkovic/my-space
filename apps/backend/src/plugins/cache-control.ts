import type { FastifyInstance } from 'fastify';

/**
 * Global `onRequest` hook (SECURITY.md §5): no browser or proxy stores an answer of the backend.
 * Registered first, so answers of the later hooks (429, 403, 401) carry the header too. A route
 * whose answer may be cached sets its own `Cache-Control`, which replaces this one.
 */
export const registerCacheControl = (app: FastifyInstance): void => {
  app.addHook('onRequest', (_request, reply, done) => {
    reply.header('cache-control', 'no-store');
    done();
  });
};
