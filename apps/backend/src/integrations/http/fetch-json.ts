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
  /** Covers the request including its body, not the wait for the limiter. */
  readonly timeoutMs?: number;
  /** Aborts the call, e.g. when the worker stops. */
  readonly signal?: AbortSignal;
};

/**
 * GETs JSON from an external source and parses it with the schema. Every failure of the source is
 * returned as an `IntegrationError`; the promise rejects only when the caller's `signal` aborts.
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
const parseRetryAfter = (header: string | null, now: Date): number => {
  if (header === null) {
    return defaultPauseMs;
  }
  if (/^\d+$/.test(header)) {
    return Number(header) * 1_000;
  }
  const retryAt = Date.parse(header);
  return Number.isNaN(retryAt) ? defaultPauseMs : Math.max(0, retryAt - now.getTime());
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
    timeoutMs = defaultTimeoutMs,
    signal,
  }: FetchJsonRequest<Schema>): Promise<IntegrationResult<z.output<Schema>>> => {
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response;
    let body: string;
    try {
      response = await fetch(url, {
        headers: { accept: 'application/json', ...headers, 'user-agent': userAgent },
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
    if (response.status === 429) {
      const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'), clock());
      limiter.pauseFor(retryAfterMs);
      return { ok: false, error: { kind: 'rate-limited', retryAfterMs } };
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
    const { source, limiter, signal } = request;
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
        ...('bodySample' in result.error && { bodySample: result.error.bodySample }),
      },
      'data source request failed',
    );
    await status.recordFailure(source, description);
    return result;
  };
};
