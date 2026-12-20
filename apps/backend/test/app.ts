import { buildApp, type BuildAppOptions } from '../src/app.ts';
import { createTestSessions } from './sessions.ts';

/** `APP_ORIGIN` of test apps; state-changing test requests send it as `Origin`. */
export const testAppOrigin = 'https://app.example.test';

/**
 * The production app with test defaults: no logging, no proxy, no readiness checks, no setup,
 * no login/logout, passkey, recovery, security log, system summary, deadline, subject, inbox,
 * notification settings, notification list, spoiler, push, Telegram webhook, Telegram test
 * message or Telegram status routes.
 */
export const buildTestApp = (options: Partial<BuildAppOptions> = {}) =>
  buildApp({
    logger: false,
    trustProxyCidrs: [],
    appOrigin: testAppOrigin,
    readinessChecks: [],
    sessions: createTestSessions().sessions,
    setup: { enabled: false },
    login: undefined,
    passkeys: undefined,
    recovery: undefined,
    securityLog: undefined,
    systemSummary: undefined,
    deadlines: undefined,
    subjects: undefined,
    inbox: undefined,
    notificationSettings: undefined,
    notificationList: undefined,
    spoilers: undefined,
    push: undefined,
    telegramWebhook: undefined,
    telegramTestMessage: undefined,
    telegramStatus: undefined,
    ...options,
  });
