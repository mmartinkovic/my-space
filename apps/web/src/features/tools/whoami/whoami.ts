import type { ApiClient, ApiResult } from '@projectu/core-api-client';
import { whoamiResponseSchema, type WhoamiResponse } from '@projectu/core-schemas';
import { apiClient } from '../../../lib/api-client.ts';

export type WhoamiSource = {
  readonly load: () => Promise<ApiResult<WhoamiResponse>>;
};

export const createWhoamiSource = ({ api }: { api: ApiClient }): WhoamiSource => ({
  load: () => api.get('/api/tools/whoami', { schema: whoamiResponseSchema }),
});

/** How the server sees the browser's request, over the web API client. */
export const whoamiSource = createWhoamiSource({ api: apiClient });
