import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiRequestError } from '../../lib/unwrap.ts';
import { isPublicPage, loginPath } from './page-access.ts';

/** TanStack Query's default number of retries, kept for every error but a missing session. */
const maxRetries = 3;

/** The backend has no valid session for this browser. Other 401s (setup token) have other codes. */
const isUnauthorized = (error: Error): boolean =>
  error instanceof ApiRequestError &&
  error.error.kind === 'api' &&
  error.error.code === 'unauthorized';

export type PageLocation = {
  readonly currentPath: () => string;
  /** Loads `path` as a new document, without a history entry for the page left behind. */
  readonly replace: (path: string) => void;
};

/**
 * A full page load instead of a router navigation: it drops everything the ended session left in
 * memory (query cache, router cache, component state).
 */
const browserLocation: PageLocation = {
  currentPath: () => window.location.pathname,
  replace: (path) => {
    window.location.replace(path);
  },
};

/**
 * The app's query client: data is fresh for 60 s and refetched on focus (ARCHITECTURE.md §7), and
 * an `unauthorized` query or mutation sends the visitor to the login page, unless the current page
 * is public.
 */
export const createGuardedQueryClient = (location: PageLocation = browserLocation): QueryClient => {
  const leaveWhenUnauthorized = (error: Error) => {
    if (isUnauthorized(error) && !isPublicPage(location.currentPath())) {
      location.replace(loginPath);
    }
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError: leaveWhenUnauthorized }),
    mutationCache: new MutationCache({ onError: leaveWhenUnauthorized }),
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        refetchOnWindowFocus: true,
        // The cache reports an error only after the last retry, and a retry cannot bring a session.
        retry: (failureCount, error) => !isUnauthorized(error) && failureCount < maxRetries,
      },
    },
  });
};
