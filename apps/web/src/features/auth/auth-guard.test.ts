import type { ApiError } from '@projectu/core-api-client';
import { MutationObserver, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unwrap } from '../../lib/unwrap.ts';
import { createGuardedQueryClient, type PageLocation } from './auth-guard.ts';

const apiError = (status: number, code: string): ApiError => ({
  kind: 'api',
  status,
  code,
  message: code,
});

const unauthorized = apiError(401, 'unauthorized');

const otherErrors: readonly { readonly name: string; readonly error: ApiError }[] = [
  { name: 'a 401 with another code', error: apiError(401, 'invalid-setup-token') },
  { name: 'a 403', error: apiError(403, 'step-up-required') },
  { name: 'a 500', error: apiError(500, 'internal') },
  { name: 'a network error', error: { kind: 'network', cause: new TypeError('Failed to fetch') } },
  {
    name: 'a 401 that is not from the API',
    error: { kind: 'invalid-response', status: 401, issues: [] },
  },
];

const createGuard = (path = '/settings/security') => {
  const replace = vi.fn<PageLocation['replace']>();
  const client = createGuardedQueryClient({ currentPath: () => path, replace });
  return { client, replace };
};

type Guard = ReturnType<typeof createGuard>;

const failingRequest = (error: ApiError) =>
  vi.fn(() => unwrap<never>(Promise.resolve({ ok: false, error })));

type FailingRequest = ReturnType<typeof failingRequest>;

/** `QueryClient.fetchQuery` turns retries off; an observer runs the query as a component does. */
const runQuery = async ({ client }: Guard, request: FailingRequest) => {
  const observer = new QueryObserver(client, { queryKey: ['test'], queryFn: request });
  const unsubscribe = observer.subscribe(() => undefined);
  await vi.runAllTimersAsync();
  expect(observer.getCurrentResult().status).toBe('error');
  unsubscribe();
};

const runMutation = async ({ client }: Guard, request: FailingRequest) => {
  const observer = new MutationObserver(client, { mutationFn: request });
  await expect(observer.mutate()).rejects.toThrow('API request failed');
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createGuardedQueryClient', () => {
  it('goes to the login page after an unauthorized query, without retrying it', async () => {
    const guard = createGuard();
    const request = failingRequest(unauthorized);

    await runQuery(guard, request);

    expect(guard.replace).toHaveBeenCalledExactlyOnceWith('/login');
    expect(request).toHaveBeenCalledOnce();
  });

  it('goes to the login page after an unauthorized mutation', async () => {
    const guard = createGuard();

    await runMutation(guard, failingRequest(unauthorized));

    expect(guard.replace).toHaveBeenCalledExactlyOnceWith('/login');
  });

  it.each(['/login', '/setup', '/recovery'])('stays on the public page %s', async (path) => {
    const guard = createGuard(path);

    await runQuery(guard, failingRequest(unauthorized));
    await runMutation(guard, failingRequest(unauthorized));

    expect(guard.replace).not.toHaveBeenCalled();
  });

  it.each(otherErrors)('retries and stays on the page after $name', async ({ error }) => {
    const guard = createGuard();
    const request = failingRequest(error);

    await runQuery(guard, request);
    await runMutation(guard, failingRequest(error));

    expect(guard.replace).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(4);
  });
});
