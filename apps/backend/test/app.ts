import { buildApp, type BuildAppOptions } from '../src/app.ts';
import { createTestSessions } from './sessions.ts';

/** `APP_ORIGIN` of test apps; state-changing test requests send it as `Origin`. */
export const testAppOrigin = 'https://app.example.test';

/**
 * The production app with test defaults: no logging, no proxy, no readiness checks, no setup,
 * no login/logout, passkey or recovery routes.
 */
export const buildTestApp = (options: Partial<BuildAppOptions> = {}) =>
  buildApp({
    logger: false,
    trustProxyCidrs: [],
    appOrigin: testAppOrigin,
    readinessChecks: [],
    sessions: createTestSessions().sessions,
    setup: { setupToken: undefined },
    login: undefined,
    passkeys: undefined,
    recovery: undefined,
    ...options,
  });
