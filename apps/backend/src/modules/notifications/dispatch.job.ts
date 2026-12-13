import type { JobLogger } from '../../jobs/boss.ts';
import type { JobDefinition } from '../../jobs/registry.ts';
import type { Dispatcher } from './dispatcher.ts';

/** Ends a hanging tick well before its notifications count as interrupted (dispatcher.ts). */
const dispatchExpireInSeconds = 5 * 60;

/** Sends due notifications every minute. A failed tick is not retried: the next one follows. */
export const createDispatchJob = ({
  dispatch,
  log,
}: {
  readonly dispatch: Dispatcher;
  readonly log: JobLogger;
}): JobDefinition => ({
  name: 'notifications.dispatch',
  cronUtc: '* * * * *',
  queue: { retryLimit: 0, expireInSeconds: dispatchExpireInSeconds },
  handler: ({ signal }) => dispatch({ signal, log }),
});
