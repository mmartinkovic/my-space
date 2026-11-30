import { cookieAuth, createApiClient } from '@projectu/core-api-client';

/**
 * The web app's API client: same origin as the page (ADR 0010), so the browser attaches the
 * session cookie. `fetch` is wrapped so it is always called with the global receiver.
 */
export const apiClient = createApiClient({
  baseUrl: '',
  auth: cookieAuth,
  fetch: (url, request) => fetch(url, request),
});
