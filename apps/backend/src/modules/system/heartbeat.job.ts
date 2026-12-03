import { userAgent } from '../../integrations/http/fetch-json.ts';
import type { JobDefinition } from '../../jobs/registry.ts';

const pingTimeoutMs = 10_000;
const loggedBodyMaxLength = 100;

/**
 * Pings the Healthchecks.io dead-man's switch (DATA-SOURCES.md §9): when the pings stop, the owner
 * gets an e-mail. Without a ping URL there is no job at all, so nothing is scheduled.
 */
export const createHeartbeatJobs = ({
  pingUrl,
}: {
  readonly pingUrl: string | undefined;
}): readonly JobDefinition[] => {
  if (pingUrl === undefined) {
    return [];
  }
  return [
    {
      name: 'system.heartbeat',
      cronUtc: '*/5 * * * *',
      handler: async ({ signal }) => {
        const response = await fetch(pingUrl, {
          headers: { 'user-agent': userAgent },
          signal: AbortSignal.any([signal, AbortSignal.timeout(pingTimeoutMs)]),
        });
        const body = await response.text();
        // An unknown check and an ignored (rate limited) ping are also answered with status 200:
        // only the body tells them apart. The URL stays out of the message, it is a secret.
        if (!response.ok || body.trim() !== 'OK') {
          throw new Error(
            `Healthchecks.io did not accept the heartbeat: ${String(response.status)} ${body.slice(0, loggedBodyMaxLength)}`,
          );
        }
      },
    },
  ];
};
