import { assertNever } from '@projectu/core-domain';
import type { z } from 'zod';
import type { JobLogger } from '../../jobs/boss.ts';
import type { Limiter } from './limiter.ts';
import type { DataSource, SourceStatus } from './source-status.ts';

/** Identifies the app to providers (Jolpica requires it). No version and no personal data. */
export const userAgent = 'projectu-dashboard';

const defaultTimeoutMs = 10_000;
/** Pause after a `429` that does not say how long to wait. */
const defaultPauseMs = 60_000;
const bodySampleMaxLength = 500;
const describedIssuesMax = 3;

/** Why a source gave no usable data. Nothing here contains the URL, which can hold secrets. */
export type IntegrationError =
  /** The provider answered `429`, or its pause is not over yet and no request was sent. */
  | { readonly kind: 'rate-limited'; readonly retryAfterMs: number }
  | { readonly kind: 'timeout'; readonly timeoutMs: number }
  | { readonly kind: 'network'; readonly cause: unknown }
  | { readonly kind: 'http-status'; readonly status: number; readonly bodySample: string }
  | { readonly kind: 'invalid-response'; readonly reason: string; readonly bodySample: string };

export type IntegrationResult<Data> =
  | { readonly ok: true; readonly data: Data }
  | { readonly ok: false; readonly error: IntegrationError };

export type FetchJsonRequest<Schema extends z.ZodType> = {
  readonly source: DataSource;
  readonly url: URL;
  readonly schema: Schema;
  /**
   * For providers that answer an empty result with `404` (OpenF1): a `404` whose body this schema
   * accepts is a success with its output. Any other `404` stays a failure.
   */
  readonly notFoundSchema?: z.ZodType<z.output<Schema>>;
  /** The source's own limiter, shared by all its calls. */
  readonly limiter: Limiter;
  readonly headers?: Readonly<Record<string, string>>;
  /** Sent as a JSON POST body; without it the request is a GET. */
  readonly body?: Readonly<Record<string, unknown>>;
  /**
   * Reads the wait in seconds from the JSON body of a `429`, for providers that put it there
   * (Telegram: `parameters.retry_after`). A readable `Retry-After` header wins.
   */
  readonly readRetryAfterSeconds?: (json: unknown) => number | undefined;
  /**
   * Reads from the headers of any response how many seconds the source must rest because its quota
   * is used up, for providers that report it (football-data.org). After a `429` it applies when
   * neither `Retry-After` nor the body has the wait.
   */
  readonly readQuotaPauseSeconds?: (headers: Headers) => number | undefined;
  /** Sees the headers of any response, for providers that report the cost of a call (Open-Meteo). */
  readonly onResponseHeaders?: (headers: Headers) => void;
  /** Keeps the response body out of the log, for bodies that repeat personal data (coordinates). */
  readonly isBodyPrivate?: boolean;
  /** Covers the request including its body, not the wait for the limiter. */
  readonly timeoutMs?: number;
  /** Aborts the call, e.g. when the worker stops. */
  readonly signal?: AbortSignal;
};

/**
 * GETs JSON from an external source (POSTs when there is a `body`) and parses it with the schema.
 * Every failure of the source is returned as an `IntegrationError`; the promise rejects only when
 * the caller's `signal` aborts.
 */
export type FetchJson = <Schema extends z.ZodType>(
  request: FetchJsonRequest<Schema>,
) => Promise<IntegrationResult<z.output<Schema>>>;

/** One line for logs, job errors and the System page; contains no response content. */
export const describeIntegrationError = (error: IntegrationError): string => {
  switch (error.kind) {
    case 'rate-limited':
      return `Rate limited, retry in ${String(Math.ceil(error.retryAfterMs / 1_000))} s`;
    case 'timeout':
      return `No complete response within ${String(error.timeoutMs)} ms`;
    case 'network':
      return 'Connection failed';
    case 'http-status':
      return `Unexpected HTTP status ${String(error.status)}`;
    case 'invalid-response':
      return `Invalid response: ${error.reason}`;
    default:
      return assertNever(error);
  }
};

/** `Retry-After` is either a number of seconds or an HTTP date (RFC 9110 §10.2.3). */
const parseRetryAfterHeader = (header: string | null, now: Date): number | undefined => {
  if (header === null) {
    return undefined;
  }
  if (/^\d+$/.test(header)) {
    return Number(header) * 1_000;
  }
  const retryAt = Date.parse(header);
  return Number.isNaN(retryAt) ? undefined : Math.max(0, retryAt - now.getTime());
};

const toWaitMs = (seconds: number | undefined): number | undefined =>
  seconds !== undefined && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1_000 : undefined;

const parseRetryAfterBody = (
  body: string,
  read: ((json: unknown) => number | undefined) | undefined,
): number | undefined => {
  if (read === undefined) {
    return undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    // Not silent: the default pause applies, and the caller logs the 429 as a failure.
    return undefined;
  }
  return toWaitMs(read(json));
};

const describeIssues = (error: z.ZodError): string =>
  error.issues
    .slice(0, describedIssuesMax)
    .map(({ path, message }) => `${path.map(String).join('.') || '(root)'}: ${message}`)
    .join('; ');

const parseBody = <Schema extends z.ZodType>(
  body: string,
  schema: Schema,
): IntegrationResult<z.output<Schema>> => {
  const invalid = (reason: string) => ({
    ok: false as const,
    error: {
      kind: 'invalid-response' as const,
      reason,
      bodySample: body.slice(0, bodySampleMaxLength),
    },
  });
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    // Not silent: the caller logs this error. The SyntaxError only repeats a part of the body.
    return invalid('not valid JSON');
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? { ok: true, data: parsed.data } : invalid(describeIssues(parsed.error));
};

export type FetchJsonOptions = {
  readonly status: SourceStatus;
  readonly log: JobLogger;
  readonly clock: () => Date;
};

/** The one way integrations read from external APIs (DATA-SOURCES.md "Common rules"). */
export const createFetchJson = ({ status, log, clock }: FetchJsonOptions): FetchJson => {
  const send = async <Schema extends z.ZodType>({
    url,
    schema,
    notFoundSchema,
    limiter,
    headers,
    body: requestBody,
    readRetryAfterSeconds,
    readQuotaPauseSeconds,
    onResponseHeaders,
    timeoutMs = defaultTimeoutMs,
    signal,
  }: FetchJsonRequest<Schema>): Promise<IntegrationResult<z.output<Schema>>> => {
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response;
    let body: string;
    try {
      response = await fetch(url, {
        ...(requestBody === undefined
          ? { method: 'GET' }
          : { method: 'POST', body: JSON.stringify(requestBody) }),
        headers: {
          accept: 'application/json',
          ...(requestBody !== undefined && { 'content-type': 'application/json' }),
          ...headers,
          'user-agent': userAgent,
        },
        // A redirect could carry an API key to another host, so it is an unexpected status instead.
        redirect: 'manual',
        signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
      });
      body = await response.text();
    } catch (error: unknown) {
      signal?.throwIfAborted();
      return {
        ok: false,
        error: timeout.aborted ? { kind: 'timeout', timeoutMs } : { kind: 'network', cause: error },
      };
    }
    onResponseHeaders?.(response.headers);
    const quotaPauseMs = toWaitMs(readQuotaPauseSeconds?.(response.headers));
    if (response.status === 429) {
      const retryAfterMs =
        parseRetryAfterHeader(response.headers.get('retry-after'), clock()) ??
        parseRetryAfterBody(body, readRetryAfterSeconds) ??
        quotaPauseMs ??
        defaultPauseMs;
      limiter.pauseFor(retryAfterMs);
      return { ok: false, error: { kind: 'rate-limited', retryAfterMs } };
    }
    if (quotaPauseMs !== undefined) {
      limiter.pauseFor(quotaPauseMs);
    }
    if (response.status === 404 && notFoundSchema !== undefined) {
      const empty = parseBody(body, notFoundSchema);
      if (empty.ok) {
        return empty;
      }
    }
    if (!response.ok) {
      const bodySample = body.slice(0, bodySampleMaxLength);
      return { ok: false, error: { kind: 'http-status', status: response.status, bodySample } };
    }
    return parseBody(body, schema);
  };

  return async (request) => {
    const { source, limiter, signal, isBodyPrivate = false } = request;
    const permit = await limiter.acquire(signal);
    if (!permit.granted) {
      // Nothing was sent, so this is no new failure: the `429` behind the pause is already counted.
      return { ok: false, error: { kind: 'rate-limited', retryAfterMs: permit.retryAfterMs } };
    }
    const result = await send(request);
    if (result.ok) {
      await status.recordSuccess(source);
      return result;
    }
    const description = describeIntegrationError(result.error);
    log.warn(
      {
        source,
        reason: description,
        ...('cause' in result.error && { err: result.error.cause }),
        ...(!isBodyPrivate &&
          'bodySample' in result.error && { bodySample: result.error.bodySample }),
      },
      'data source request failed',
    );
    await status.recordFailure(source, description);
    return result;
  };
};
