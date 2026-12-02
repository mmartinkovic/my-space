import { buildServiceWorkerScript } from '../../features/pwa/service-worker-script.ts';

// Rendered once by `next build`, so the random version below is the same until the next build.
export const dynamic = 'force-static';

// The proxy sets `Cache-Control` (SECURITY.md §5).
export const GET = async (): Promise<Response> =>
  new Response(await buildServiceWorkerScript(crypto.randomUUID()), {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
  });
