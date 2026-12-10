import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { systemSummaryResponseSchema } from '@projectu/core-schemas';
import type { SystemSummaryReader } from './summary.service.ts';

/** Dependencies of the System page route; absent in a process without the `api` role. */
export type SystemSummaryRoutesOptions = { readonly summary: SystemSummaryReader };

/**
 * Server health for the System page (features/settings-and-system.md). Needs a full session
 * (global auth hook); reading it is not a sensitive action, so no step-up.
 */
export const systemSummaryRoutes: FastifyPluginCallbackZod<SystemSummaryRoutesOptions> = (
  app,
  { summary },
  done,
) => {
  app.get(
    '/api/system/summary',
    { schema: { response: { 200: systemSummaryResponseSchema } } },
    () => summary(),
  );

  done();
};
