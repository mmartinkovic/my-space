import { buildApp } from './app.ts';
import { formatConfigIssues, loadConfig } from './config.ts';
import { createDatabase } from './db/client.ts';
import { databaseReadinessCheck } from './db/readiness.ts';
import {
  createFootballDataClient,
  createFootballDataLimiter,
} from './integrations/football-data/client.ts';
import { createFetchJson } from './integrations/http/fetch-json.ts';
import { createSourceStatus } from './integrations/http/source-status.ts';
import { createJolpicaClient, createJolpicaLimiter } from './integrations/jolpica/client.ts';
import { createOpenMeteoClient, createOpenMeteoLimiter } from './integrations/open-meteo/client.ts';
import { createTelegramClient } from './integrations/telegram/client.ts';
import { createJobRunner, type JobLogger, type JobRunner } from './jobs/boss.ts';
import { createLoggerOptions } from './logger.ts';
import { createAuthEventReader, createAuthEventWriter } from './modules/auth/auth-event.ts';
import { createChallengeRepository } from './modules/auth/challenge.repository.ts';
import { createCredentialRepository } from './modules/auth/credential.repository.ts';
import { createRecoveryCodeRepository } from './modules/auth/recovery-codes.ts';
import { createSessionRepository } from './modules/auth/session.repository.ts';
import { createSessionService } from './modules/auth/session.service.ts';
import { createSetupRepository } from './modules/auth/setup.repository.ts';
import { createWebAuthnService } from './modules/auth/webauthn.service.ts';
import { createDeadlineRepository } from './modules/deadlines/repository.ts';
import { createSubjectRepository } from './modules/deadlines/subjects.repository.ts';
import { createF1ScheduleSyncJob } from './modules/f1/sync.job.ts';
import { createFootballSyncJobs } from './modules/football/sync.job.ts';
import { createPushChannel } from './modules/notifications/channels/push.ts';
import { createTelegramChannel } from './modules/notifications/channels/telegram.ts';
import { createDispatchJob } from './modules/notifications/dispatch.job.ts';
import { createDispatcher } from './modules/notifications/dispatcher.ts';
import { createNotificationListReader } from './modules/notifications/list.repository.ts';
import { renderNotification } from './modules/notifications/render.ts';
import { createNotificationSettingsRepository } from './modules/notifications/settings.repository.ts';
import {
  createSecurityAlertSender,
  createSourceOutageNotifier,
} from './modules/notifications/system.ts';
import { createPushSubscriptionRepository } from './modules/push/repository.ts';
import { createPushSender } from './modules/push/sender.ts';
import { createLocaleReader } from './modules/settings/locale.ts';
import { createSpoilerService } from './modules/sports/spoiler.service.ts';
import { createCleanupJob } from './modules/system/cleanup.job.ts';
import { createHeartbeatJobs } from './modules/system/heartbeat.job.ts';
import { createSystemSummaryReader } from './modules/system/summary.service.ts';
import { createTelegramRouter } from './modules/telegram/router.ts';
import { createTelegramUpdateRepository } from './modules/telegram/update.repository.ts';
import { createWeatherRefreshJob } from './modules/weather/refresh.job.ts';
import { createShutdownHandler } from './shutdown.ts';

const shutdownTimeoutMs = 10_000;
/** Leaves room within the shutdown limit for closing the HTTP server and the DB pool. */
const jobStopTimeoutMs = 7_000;

const result = loadConfig(process.env);
if (!result.ok) {
  process.stderr.write(formatConfigIssues(result.issues));
  process.exit(1);
}
const { config } = result;

const database = createDatabase({
  url: config.databaseUrl,
  maxConnections: 5,
  onPoolError: (error) => {
    app.log.error({ err: error }, 'idle database client failed');
  },
});

const clock = () => new Date();

const isApi = config.backendRoles.includes('api');
const authEvents = createAuthEventWriter(database.db);
const securityAlerts = createSecurityAlertSender(database.db);
const credentials = createCredentialRepository(database.db);
const webauthn = createWebAuthnService({
  appOrigin: config.appOrigin,
  rpId: config.webauthnRpId,
  rpName: config.webauthnRpName,
  challenges: createChallengeRepository(database.db),
  credentials,
});

const pushSubscriptions = createPushSubscriptionRepository(database.db);
const sendPush =
  config.vapid === undefined
    ? undefined
    : createPushSender({ subscriptions: pushSubscriptions, vapid: config.vapid, clock });

/** Lets integrations be created before the app that owns the logger; they log only after it exists. */
const log: JobLogger = {
  info: (fields, message) => {
    app.log.info(fields, message);
  },
  warn: (fields, message) => {
    app.log.warn(fields, message);
  },
  error: (fields, message) => {
    app.log.error(fields, message);
  },
};
const fetchJson = createFetchJson({
  status: createSourceStatus({
    db: database.db,
    clock,
    log,
    notifyOutage: createSourceOutageNotifier(database.db),
  }),
  log,
  clock,
});
/** One per process, because it holds the limiter of the Bot API; `undefined` without a token. */
const telegram =
  config.telegramBotToken === undefined
    ? undefined
    : createTelegramClient({ fetchJson, token: config.telegramBotToken });

const readLocale = createLocaleReader(database.db);

const app = buildApp({
  logger: createLoggerOptions(config),
  trustProxyCidrs: config.trustProxyCidrs,
  appOrigin: config.appOrigin,
  readinessChecks: [databaseReadinessCheck(database.pool)],
  sessions: createSessionService({
    repository: createSessionRepository(database.db),
    clock,
  }),
  // Auth flows are an API module: a worker-only process answers their routes with 404 / 401.
  setup: isApi
    ? {
        enabled: true,
        envSetupToken: config.setupToken,
        repository: createSetupRepository(database.db),
        webauthn,
        authEvents,
        securityAlerts,
        clock,
      }
    : { enabled: false },
  login: isApi ? { webauthn, authEvents, clock } : undefined,
  passkeys: isApi ? { webauthn, credentials, authEvents, securityAlerts, clock } : undefined,
  recovery: isApi
    ? {
        recoveryCodes: createRecoveryCodeRepository(database.db),
        webauthn,
        credentials,
        authEvents,
        securityAlerts,
        clock,
      }
    : undefined,
  securityLog: isApi ? { authEvents: createAuthEventReader(database.db) } : undefined,
  systemSummary: isApi
    ? {
        summary: createSystemSummaryReader({
          db: database.db,
          clock,
          appVersion: config.gitSha,
        }),
      }
    : undefined,
  deadlines: isApi ? { deadlines: createDeadlineRepository(database.db), clock } : undefined,
  subjects: isApi ? { subjects: createSubjectRepository(database.db) } : undefined,
  notificationSettings: isApi
    ? { settings: createNotificationSettingsRepository(database.db), clock }
    : undefined,
  notificationList: isApi
    ? { notifications: createNotificationListReader(database.db) }
    : undefined,
  spoilers: isApi ? { spoilers: createSpoilerService({ db: database.db, clock }) } : undefined,
  // Without VAPID keys Web Push is disabled: no subscriptions, and the public key route answers 404.
  push:
    isApi && config.vapid !== undefined && sendPush !== undefined
      ? {
          subscriptions: pushSubscriptions,
          vapidPublicKey: config.vapid.publicKey,
          sendPush,
          readLocale,
          appOrigin: config.appOrigin,
        }
      : undefined,
  // Without a webhook secret and an allowed chat the bot accepts no input; without a token it could
  // not answer, so the webhook stays off as well.
  telegramWebhook:
    isApi && config.telegramWebhook !== undefined && telegram !== undefined
      ? {
          ...config.telegramWebhook,
          updates: createTelegramUpdateRepository({ db: database.db, clock }),
          handleUpdate: createTelegramRouter({
            client: telegram,
            chatId: config.telegramWebhook.allowedChatId,
            readLocale: createLocaleReader(database.db),
          }),
        }
      : undefined,
  // Sending needs the bot token and the chat; the webhook secret is not needed.
  telegramTestMessage:
    isApi && telegram !== undefined && config.telegramAllowedChatId !== undefined
      ? { client: telegram, chatId: config.telegramAllowedChatId, readLocale }
      : undefined,
  // Always there, so that the app can say that the bot is not set up. Without the webhook secret or
  // the chat the webhook route above is off, so there is no state to ask Telegram for.
  telegramStatus: isApi
    ? {
        client: config.telegramWebhook === undefined ? undefined : telegram,
        appOrigin: config.appOrigin,
      }
    : undefined,
});

const jolpica = createJolpicaClient({ fetchJson, limiter: createJolpicaLimiter() });
const openMeteo = createOpenMeteoClient({ fetchJson, limiter: createOpenMeteoLimiter() });
const footballData =
  config.footballDataApiToken === undefined
    ? undefined
    : createFootballDataClient({
        fetchJson,
        limiter: createFootballDataLimiter(),
        token: config.footballDataApiToken,
      });

const jobs: JobRunner | undefined = config.backendRoles.includes('worker')
  ? createJobRunner({
      connectionString: config.databaseUrl,
      definitions: [
        createCleanupJob({ db: database.db, clock, log: app.log }),
        createDispatchJob({
          dispatch: createDispatcher({
            db: database.db,
            render: renderNotification,
            channels: {
              ...(sendPush !== undefined && {
                web_push: createPushChannel({ sendPush, appOrigin: config.appOrigin }),
              }),
              ...(telegram !== undefined &&
                config.telegramAllowedChatId !== undefined && {
                  telegram: createTelegramChannel({
                    client: telegram,
                    chatId: config.telegramAllowedChatId,
                  }),
                }),
            },
            clock,
          }),
          log: app.log,
        }),
        createF1ScheduleSyncJob({ db: database.db, jolpica, clock, log: app.log }),
        ...createFootballSyncJobs({ db: database.db, footballData, clock, log: app.log }),
        createWeatherRefreshJob({ db: database.db, openMeteo, clock, log: app.log }),
        ...createHeartbeatJobs({ pingUrl: config.healthchecksHeartbeatUrl }),
      ],
      log: app.log,
      stopTimeoutMs: jobStopTimeoutMs,
    })
  : undefined;

// One hook so the order is fixed: running jobs finish before the pool they use is closed.
app.addHook('onClose', async () => {
  await jobs?.stop();
  await database.close();
});

const shutdown = createShutdownHandler({
  close: () => app.close(),
  log: app.log,
  exit: (code) => process.exit(code),
  timeoutMs: shutdownTimeoutMs,
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, (received) => void shutdown(received));
}

// The HTTP server runs in every role: `/api/health/*` serves the container healthcheck.
// API modules are switched on by the `api` role (auth flows above), the pg-boss worker by `worker`.
app.log.info({ roles: config.backendRoles }, 'starting backend');
await jobs?.start();
await app.listen({ host: config.backendHost, port: config.backendPort });
