import type { ApiError, ApiResult } from '@projectu/core-api-client';
import { assertNever } from '@projectu/core-domain';

const describeError = (error: ApiError): string => {
  switch (error.kind) {
    case 'network':
      return 'API request failed: no response';
    case 'api':
      return `API request failed: ${String(error.status)} ${error.code}`;
    case 'invalid-response':
      return `API request failed: invalid response (${String(error.status)})`;
    default:
      return assertNever(error);
  }
};

/** Thrown by `unwrap`; components read `error` to decide what to show. */
export class ApiRequestError extends Error {
  override readonly name = 'ApiRequestError';
  readonly error: ApiError;

  constructor(error: ApiError) {
    super(describeError(error), error.kind === 'network' ? { cause: error.cause } : undefined);
    this.error = error;
  }
}

/**
 * Turns an `ApiResult` into its data or a thrown `ApiRequestError`, the shape TanStack Query
 * expects from a query or mutation function.
 */
export const unwrap = async <Data>(result: Promise<ApiResult<Data>>): Promise<Data> => {
  const settled = await result;
  if (settled.ok) {
    return settled.data;
  }
  throw new ApiRequestError(settled.error);
};
