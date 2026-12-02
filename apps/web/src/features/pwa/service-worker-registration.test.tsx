// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceWorkerRegistration } from './service-worker-registration.tsx';

const register = vi.fn(() => Promise.resolve());

beforeEach(() => {
  register.mockClear();
  vi.stubGlobal('navigator', { serviceWorker: { register } });
});

afterEach(cleanup);

describe('ServiceWorkerRegistration', () => {
  it('registers the worker for the whole app in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    render(<ServiceWorkerRegistration />);

    expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
  });

  it('does not register it in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    render(<ServiceWorkerRegistration />);

    expect(register).not.toHaveBeenCalled();
  });

  it('does nothing in a browser without service workers', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('navigator', {});

    expect(() => render(<ServiceWorkerRegistration />)).not.toThrow();
  });
});
