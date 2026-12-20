import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from '@fastify/type-provider-zod';
import Fastify from 'fastify';
import type { LoggerOptions } from './logger.ts';
import {
  authEventsRoutes,
  type AuthEventsRoutesOptions,
} from './modules/auth/auth-events.routes.ts';
import { credentialsRoutes, type PasskeyOptions } from './modules/auth/credentials.routes.ts';
import { loginRoutes, type LoginOptions } from './modules/auth/login.routes.ts';
import { logoutRoutes } from './modules/auth/logout.routes.ts';
import { recoveryRoutes, type RecoveryOptions } from './modules/auth/recovery.routes.ts';
import type { SessionService } from './modules/auth/session.service.ts';
import { sessionsRoutes } from './modules/auth/sessions.routes.ts';
import { setupRoutes, type SetupOptions } from './modules/auth/setup.routes.ts';
import { stepUpRoutes } from './modules/auth/step-up.routes.ts';
import { deadlinesRoutes, type DeadlinesRoutesOptions } from './modules/deadlines/routes.ts';
import { subjectsRoutes, type SubjectsRoutesOptions } from './modules/deadlines/subjects.routes.ts';
import { inboxRoutes, type InboxRoutesOptions } from './modules/inbox/routes.ts';
import {
  notificationListRoutes,
  type NotificationListRoutesOptions,
} from './modules/notifications/list.routes.ts';
import {
  notificationSettingsRoutes,
  type NotificationSettingsRoutesOptions,
} from './modules/notifications/settings.routes.ts';
import { pushRoutes, type PushRoutesOptions } from './modules/push/routes.ts';
import { spoilerRoutes, type SpoilerRoutesOptions } from './modules/sports/spoiler.routes.ts';
import { healthRoutes, type ReadinessCheck } from './modules/system/health.routes.ts';
import {
  systemSummaryRoutes,
  type SystemSummaryRoutesOptions,
} from './modules/system/summary.routes.ts';
import {
  telegramStatusRoutes,
  type TelegramStatusRoutesOptions,
} from './modules/telegram/status.routes.ts';
import {
  telegramTestMessageRoutes,
  type TelegramTestMessageRoutesOptions,
} from './modules/telegram/test-message.routes.ts';
import {
  telegramWebhookRoutes,
  type TelegramWebhookRoutesOptions,
} from './modules/telegram/webhook.routes.ts';
import { whoamiRoutes } from './modules/tools/whoami.routes.ts';
import { registerAuth } from './plugins/auth.ts';
import { registerCacheControl } from './plugins/cache-control.ts';
import { registerCsrfOrigin } from './plugins/csrf-origin.ts';
import { registerErrorHandling } from './plugins/error-handler.ts';
import { registerRateLimit } from './plugins/rate-limit.ts';

export type BuildAppOptions = {
  /** Logger options, or `false` to disable logging (tests). */
  readonly logger: LoggerOptions | false;
  /**
   * CIDRs of the reverse proxy whose `X-Forwarded-For` is trusted (SECURITY.md §6).
   * Empty = trust no one, `request.ip` is the socket address.
   */
  readonly trustProxyCidrs: readonly string[];
  /** `APP_ORIGIN`: the only origin allowed to send state-changing requests. */
  readonly appOrigin: string;
  /** Dependencies `/api/health/ready` verifies. */
  readonly readinessChecks: readonly ReadinessCheck[];
  /** Resolves session cookies for the global auth hook. */
  readonly sessions: SessionService;
  /** First-passkey setup; `{ enabled: false }` disables it (no `api` role, the routes answer 404). */
  readonly setup: SetupOptions;
  /**
   * Passkey login, logout, step-up and the sessions list; `undefined` leaves them unregistered
   * (no `api` role).
   */
  readonly login: LoginOptions | undefined;
  /** Passkey management; `undefined` leaves it unregistered (no `api` role). */
  readonly passkeys: PasskeyOptions | undefined;
  /** Recovery with a one-time code; `undefined` leaves it unregistered (no `api` role). */
  readonly recovery: RecoveryOptions | undefined;
  /** Recent security events; `undefined` leaves the route unregistered (no `api` role). */
  readonly securityLog: AuthEventsRoutesOptions | undefined;
  /** System page summary; `undefined` leaves the route unregistered (no `api` role). */
  readonly systemSummary: SystemSummaryRoutesOptions | undefined;
  /** School deadlines; `undefined` leaves the routes unregistered (no `api` role). */
  readonly deadlines: DeadlinesRoutesOptions | undefined;
  /** School subjects; `undefined` leaves the routes unregistered (no `api` role). */
  readonly subjects: SubjectsRoutesOptions | undefined;
  /** Quick capture and triage; `undefined` leaves the routes unregistered (no `api` role). */
  readonly inbox: InboxRoutesOptions | undefined;
  /** Channel matrix and quiet hours; `undefined` leaves them unregistered (no `api` role). */
  readonly notificationSettings: NotificationSettingsRoutesOptions | undefined;
  /** Upcoming and recent notifications; `undefined` leaves the route unregistered (no `api` role). */
  readonly notificationList: NotificationListRoutesOptions | undefined;
  /** Spoiler settings and watched marks; `undefined` leaves the routes unregistered (no `api` role). */
  readonly spoilers: SpoilerRoutesOptions | undefined;
  /**
   * Web Push subscriptions and the VAPID public key; `undefined` leaves them unregistered (no `api`
   * role, or no VAPID keys configured).
   */
  readonly push: PushRoutesOptions | undefined;
  /**
   * Telegram webhook; `undefined` leaves it unregistered (no `api` role, or no webhook secret or
   * allowed chat configured).
   */
  readonly telegramWebhook: TelegramWebhookRoutesOptions | undefined;
  /**
   * Telegram test message; `undefined` leaves it unregistered (no `api` role, or no bot token or
   * allowed chat configured).
   */
  readonly telegramTestMessage: TelegramTestMessageRoutesOptions | undefined;
  /** Telegram webhook status; `undefined` leaves the route unregistered (no `api` role). */
  readonly telegramStatus: TelegramStatusRoutesOptions | undefined;
};

const readinessCheckTimeoutMs = 2000;

/** Composition root of the HTTP app; later tasks register their plugins and routes here. */
export const buildApp = ({
  logger,
  trustProxyCidrs,
  appOrigin,
  readinessChecks,
  sessions,
  setup,
  login,
  passkeys,
  recovery,
  securityLog,
  systemSummary,
  deadlines,
  subjects,
  inbox,
  notificationSettings,
  notificationList,
  spoilers,
  push,
  telegramWebhook,
  telegramTestMessage,
  telegramStatus,
}: BuildAppOptions) => {
  const app = Fastify({
    logger,
    trustProxy: trustProxyCidrs.length > 0 ? [...trustProxyCidrs] : false,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);
  // `onRequest` hooks run in this order: cache header → rate limit → Origin check → session.
  registerCacheControl(app);
  registerRateLimit(app);
  registerCsrfOrigin(app, { appOrigin });
  registerAuth(app, { sessions });
  app.register(healthRoutes, {
    checks: readinessChecks,
    checkTimeoutMs: readinessCheckTimeoutMs,
  });
  app.register(setupRoutes, { setup, sessions });
  app.register(whoamiRoutes);
  if (login !== undefined) {
    app.register(loginRoutes, { ...login, sessions });
    app.register(logoutRoutes, { sessions, authEvents: login.authEvents });
    app.register(stepUpRoutes, { webauthn: login.webauthn, sessions, clock: login.clock });
    app.register(sessionsRoutes, { sessions, authEvents: login.authEvents, clock: login.clock });
  }
  if (passkeys !== undefined) {
    app.register(credentialsRoutes, passkeys);
  }
  if (recovery !== undefined) {
    app.register(recoveryRoutes, { ...recovery, sessions });
  }
  if (securityLog !== undefined) {
    app.register(authEventsRoutes, securityLog);
  }
  if (systemSummary !== undefined) {
    app.register(systemSummaryRoutes, systemSummary);
  }
  if (deadlines !== undefined) {
    app.register(deadlinesRoutes, deadlines);
  }
  if (subjects !== undefined) {
    app.register(subjectsRoutes, subjects);
  }
  if (inbox !== undefined) {
    app.register(inboxRoutes, inbox);
  }
  if (notificationSettings !== undefined) {
    app.register(notificationSettingsRoutes, notificationSettings);
  }
  if (notificationList !== undefined) {
    app.register(notificationListRoutes, notificationList);
  }
  if (spoilers !== undefined) {
    app.register(spoilerRoutes, spoilers);
  }
  if (push !== undefined) {
    app.register(pushRoutes, push);
  }
  if (telegramWebhook !== undefined) {
    app.register(telegramWebhookRoutes, telegramWebhook);
  }
  if (telegramTestMessage !== undefined) {
    app.register(telegramTestMessageRoutes, telegramTestMessage);
  }
  if (telegramStatus !== undefined) {
    app.register(telegramStatusRoutes, telegramStatus);
  }
  return app;
};

export type App = ReturnType<typeof buildApp>;
