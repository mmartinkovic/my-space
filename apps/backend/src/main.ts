import { buildApp } from './app.ts';
import { formatConfigIssues, loadConfig } from './config.ts';
import { createDatabase } from './db/client.ts';
import { databaseReadinessCheck } from './db/readiness.ts';
import { createJobRunner, type JobRunner } from './jobs/boss.ts';
import { createLoggerOptions } from './logger.ts';
import { createSessionRepository } from './modules/auth/session.repository.ts';
import { createSessionService } from './modules/auth/session.service.ts';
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

const app = buildApp({
  logger: createLoggerOptions(config),
  trustProxyCidrs: config.trustProxyCidrs,
  appOrigin: config.appOrigin,
  readinessChecks: [databaseReadinessCheck(database.pool)],
  sessions: createSessionService({
    repository: createSessionRepository(database.db),
    clock: () => new Date(),
  }),
});

const jobs: JobRunner | undefined = config.backendRoles.includes('worker')
  ? createJobRunner({
      connectionString: config.databaseUrl,
      // Job definitions are added by the modules that own them (from P0-09b).
      definitions: [],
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
// Role-specific parts plug in here: API modules (from P0-06c) and the pg-boss worker above.
app.log.info({ roles: config.backendRoles }, 'starting backend');
await jobs?.start();
await app.listen({ host: config.backendHost, port: config.backendPort });
