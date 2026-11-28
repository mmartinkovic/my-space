import {
  errorResponseSchema,
  type ErrorResponse,
  type ValidationIssue,
} from '@projectu/core-schemas';
import type { z } from 'zod';
import type { AuthStrategy, RequestAuth } from './auth.ts';
import { joinUrl, withQuery, type QueryParams } from './url.ts';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export type FetchRequest = {
  method: Method;
  headers: Record<string, string>;
  credentials: RequestAuth['credentials'];
  body?: string;
};

export type FetchResponse = {
  readonly ok: boolean;
  readonly status: number;
  text: () => Promise<string>;
};

/**
 * The part of the platform `fetch` the client uses. Declared here because this package is
 * built without DOM or Node typings; the global `fetch` of every target satisfies it.
 */
export type FetchLike = (url: string, request: FetchRequest) => Promise<FetchResponse>;

export type ApiError =
  /** No response, or the connection broke while reading it. */
  | { readonly kind: 'network'; readonly cause: unknown }
  /** The API refused the request with its error body (ARCHITECTURE.md §8). */
  | ({ readonly kind: 'api'; readonly status: number } & Readonly<ErrorResponse['error']>)
  /** The body is not what the contract promises (wrong shape, not JSON, proxy error page). */
  | {
      readonly kind: 'invalid-response';
      readonly status: number;
      readonly issues: readonly ValidationIssue[];
    };

export type ApiResult<Data> =
  { readonly ok: true; readonly data: Data } | { readonly ok: false; readonly error: ApiError };

export type ReadOptions<Schema extends z.ZodType> = {
  /** Parses the 2xx body; use `z.undefined()` for responses without one (204). */
  readonly schema: Schema;
  readonly query?: QueryParams;
};

export type WriteOptions<Schema extends z.ZodType> = ReadOptions<Schema> & {
  readonly body?: object;
};

type Write = <Schema extends z.ZodType>(
  path: string,
  options: WriteOptions<Schema>,
) => Promise<ApiResult<z.output<Schema>>>;

export type ApiClient = {
  readonly get: <Schema extends z.ZodType>(
    path: string,
    options: ReadOptions<Schema>,
  ) => Promise<ApiResult<z.output<Schema>>>;
  readonly post: Write;
  readonly patch: Write;
  readonly delete: Write;
};

export type ApiClientOptions = {
  /** `''` for same-origin web, the server's origin for native clients. */
  readonly baseUrl: string;
  readonly auth: AuthStrategy;
  readonly fetch: FetchLike;
};

const parseJson = (
  text: string,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } => {
  if (text === '') {
    return { ok: true, value: undefined };
  }
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch {
    // Not silent: the caller turns this into an `invalid-response` error with the status.
    return { ok: false };
  }
};

const toValidationIssues = (error: z.ZodError): ValidationIssue[] =>
  error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }));

const invalidResponse = (status: number, issues: readonly ValidationIssue[]) => ({
  ok: false as const,
  error: { kind: 'invalid-response' as const, status, issues },
});

const toResult = <Schema extends z.ZodType>({
  response,
  text,
  schema,
}: {
  response: FetchResponse;
  text: string;
  schema: Schema;
}): ApiResult<z.output<Schema>> => {
  const { status } = response;
  const json = parseJson(text);
  if (!json.ok) {
    return invalidResponse(status, [{ path: '', message: 'Response is not valid JSON' }]);
  }
  if (!response.ok) {
    const failure = errorResponseSchema.safeParse(json.value);
    return failure.success
      ? { ok: false, error: { kind: 'api', status, ...failure.data.error } }
      : invalidResponse(status, toValidationIssues(failure.error));
  }
  const body = schema.safeParse(json.value);
  return body.success
    ? { ok: true, data: body.data }
    : invalidResponse(status, toValidationIssues(body.error));
};

/**
 * Typed access to the backend: every response is parsed with its schema and every expected
 * failure is returned as an `ApiError`. Only a failing auth strategy rejects.
 */
export const createApiClient = ({ baseUrl, auth, fetch: send }: ApiClientOptions): ApiClient => {
  const request = async <Schema extends z.ZodType>({
    method,
    path,
    schema,
    query,
    body,
  }: WriteOptions<Schema> & { method: Method; path: string }): Promise<
    ApiResult<z.output<Schema>>
  > => {
    const { credentials, headers } = await auth();
    const init: FetchRequest = {
      method,
      credentials,
      headers: { Accept: 'application/json', ...headers },
    };
    // State-changing requests are JSON only (SECURITY.md T2). A JSON content type with an
    // empty body is rejected by the server, so a body-less write sends an empty object.
    if (method !== 'GET') {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body ?? {});
    }

    let response: FetchResponse;
    let text: string;
    try {
      response = await send(withQuery(joinUrl(baseUrl, path), query), init);
      text = await response.text();
    } catch (cause: unknown) {
      return { ok: false, error: { kind: 'network', cause } };
    }
    return toResult({ response, text, schema });
  };

  const write =
    (method: Method): Write =>
    (path, options) =>
      request({ ...options, method, path });

  return {
    get: (path, options) => request({ ...options, method: 'GET', path }),
    post: write('POST'),
    patch: write('PATCH'),
    delete: write('DELETE'),
  };
};
