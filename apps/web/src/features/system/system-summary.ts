import type { ApiClient, ApiResult } from '@projectu/core-api-client';
import {
  systemSummaryResponseSchema,
  type BackupRun,
  type DataSourceHealth,
  type SystemSummaryResponse,
} from '@projectu/core-schemas';
import { apiClient } from '../../lib/api-client.ts';

export type SystemSummarySource = {
  readonly load: () => Promise<ApiResult<SystemSummaryResponse>>;
};

export const createSystemSummarySource = ({ api }: { api: ApiClient }): SystemSummarySource => ({
  load: () => api.get('/api/system/summary', { schema: systemSummaryResponseSchema }),
});

/** The System page's data over the web API client. */
export const systemSummarySource = createSystemSummarySource({ api: apiClient });

/** A source is failing while its latest calls failed; one success resets the count. */
export const isFailing = ({ consecutiveFailures }: DataSourceHealth): boolean =>
  consecutiveFailures > 0;

export type BackupStatus = 'running' | 'succeeded' | 'failed';

export const backupStatus = ({ succeeded }: BackupRun): BackupStatus => {
  if (succeeded === null) return 'running';
  return succeeded ? 'succeeded' : 'failed';
};
