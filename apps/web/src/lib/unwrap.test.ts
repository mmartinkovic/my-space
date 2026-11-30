import type { ApiError, ApiResult } from '@projectu/core-api-client';
import { describe, expect, it } from 'vitest';
import { ApiRequestError, unwrap } from './unwrap.ts';

const failed = (error: ApiError): Promise<ApiResult<never>> =>
  Promise.resolve({ ok: false, error });

const rejection = async (result: Promise<ApiResult<never>>): Promise<ApiRequestError> => {
  try {
    await unwrap(result);
  } catch (error: unknown) {
    if (error instanceof ApiRequestError) {
      return error;
    }
    throw new Error('unwrap threw something other than ApiRequestError', { cause: error });
  }
  throw new Error('unwrap resolved instead of throwing');
};

describe('unwrap', () => {
  it('resolves with the data of a successful result', async () => {
    await expect(unwrap(Promise.resolve({ ok: true, data: { id: 1 } }))).resolves.toEqual({
      id: 1,
    });
  });

  it('resolves with undefined for a body-less success', async () => {
    await expect(unwrap(Promise.resolve({ ok: true, data: undefined }))).resolves.toBeUndefined();
  });

  it('throws a network error with its cause', async () => {
    const cause = new TypeError('Failed to fetch');
    const error = await rejection(failed({ kind: 'network', cause }));

    expect(error.error).toEqual({ kind: 'network', cause });
    expect(error.cause).toBe(cause);
    expect(error.message).toBe('API request failed: no response');
  });

  it('throws an api error with status and code', async () => {
    const apiError: ApiError = {
      kind: 'api',
      status: 403,
      code: 'step-up-required',
      message: 'Step-up required',
    };
    const error = await rejection(failed(apiError));

    expect(error.error).toEqual(apiError);
    expect(error.message).toBe('API request failed: 403 step-up-required');
    expect(error.name).toBe('ApiRequestError');
  });

  it('throws an invalid-response error with its issues', async () => {
    const invalid: ApiError = {
      kind: 'invalid-response',
      status: 502,
      issues: [{ path: '', message: 'Response is not valid JSON' }],
    };
    const error = await rejection(failed(invalid));

    expect(error.error).toEqual(invalid);
    expect(error.message).toBe('API request failed: invalid response (502)');
    expect(error.cause).toBeUndefined();
  });
});
