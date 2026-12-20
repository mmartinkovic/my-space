import { type Config, formatConfigIssues, loadConfig } from './config.ts';
import { createDatabase, type DatabaseHandle } from './db/client.ts';
import { runMigrations } from './db/migrate.ts';
import { createFetchJson } from './integrations/http/fetch-json.ts';
import { createTelegramClient, type TelegramClient } from './integrations/telegram/client.ts';
import { resetAuth } from './modules/auth/reset.ts';
import { generateVapidKeys } from './modules/push/vapid.ts';
import { createLocaleReader } from './modules/settings/locale.ts';
import {
  backupRecordUsage,
  parseBackupRecordArgs,
  recordBackupRun,
} from './modules/system/backup-record.ts';
import {
  findLastPrivateChat,
  requireBotToken,
  requireWebhookSecret,
  setTelegramWebhook,
} from './modules/telegram/setup.ts';

const withDatabase = async (
  databaseUrl: string,
  run: (database: DatabaseHandle) => Promise<string>,
): Promise<string> => {
  const database = createDatabase({
    url: databaseUrl,
    maxConnections: 1,
    onPoolError: (error) => {
      process.stderr.write(`database connection error: ${error.message}\n`);
    },
  });
  try {
    return await run(database);
  } finally {
    await database.close();
  }
};

/**
 * A failed call ends the command with its reason, so it is neither logged nor counted in
 * `data_source_status`: the operator sees it at once, and the running backend is not affected.
 */
const createOperatorTelegramClient = (token: string): TelegramClient =>
  createTelegramClient({
    token,
    fetchJson: createFetchJson({
      status: {
        recordSuccess: () => Promise.resolve(),
        recordFailure: () => Promise.resolve(),
      },
      log: { info: () => undefined, warn: () => undefined, error: () => undefined },
      clock: () => new Date(),
    }),
  });

/**
 * Operator CLI: `node src/cli.ts <command>` (production: `docker compose run --rm backend
 * node src/cli.ts <command>`). Output goes to stdout/stderr for a human at a terminal.
 */
const commands = {
  'db:migrate': (config: Config): Promise<string> =>
    withDatabase(config.databaseUrl, async ({ db, pool }) => {
      // Fail fast on wrong credentials/host even when there is nothing to migrate (deploy.sh relies on it).
      await pool.query('select 1');
      const outcome = await runMigrations(db);
      return outcome === 'applied' ? 'Migrations applied.' : 'No migrations to apply yet.';
    }),

  /** Lockout last resort (SECURITY.md §3 (5)); the token is printed here and nowhere else. */
  'auth:reset': (config: Config): Promise<string> =>
    withDatabase(config.databaseUrl, async ({ db }) => {
      const { setupToken, expiresAt, removed } = await resetAuth({ db, now: new Date() });
      return [
        `Auth reset: removed ${String(removed.passkeys)} passkeys, ${String(removed.recoveryCodes)} recovery codes and ${String(removed.sessions)} sessions.`,
        `One-time setup token, valid until ${expiresAt.toISOString()} (15 minutes):`,
        '',
        `  ${setupToken}`,
        '',
        `Open ${config.appOrigin}/setup and enter it to register a new passkey; new recovery codes are issued there.`,
        'Running auth:reset again replaces the token.',
      ].join('\n');
    }),

  /** Called by ops/backup.sh and ops/restore-test.sh at the end of every run (DEPLOYMENT.md §7). */
  'backup:record': async (config: Config, args: readonly string[]): Promise<string> => {
    const parsed = parseBackupRecordArgs(args);
    if (!parsed.ok) {
      throw new Error(`invalid arguments: ${parsed.error}\nUsage: ${backupRecordUsage}`);
    }
    const { report } = parsed;
    return withDatabase(config.databaseUrl, async ({ db }) => {
      const id = await recordBackupRun({ db, report, now: new Date() });
      const outcome =
        report.outcome === 'success' ? `success, ${String(report.sizeBytes)} bytes` : 'failure';
      return `Backup run recorded (${report.kind}, ${outcome}; id ${id}).`;
    });
  },

  /** Finds the value of TELEGRAM_ALLOWED_CHAT_ID (features/telegram-bot.md "Setup", step 2). */
  'telegram:whoami': async (config: Config): Promise<string> =>
    findLastPrivateChat(createOperatorTelegramClient(requireBotToken(config))),

  /** Run again after a change of the origin, the token, the secret or the command list. */
  'telegram:set-webhook': async (config: Config): Promise<string> => {
    const client = createOperatorTelegramClient(requireBotToken(config));
    const secret = requireWebhookSecret(config);
    return withDatabase(config.databaseUrl, ({ db }) =>
      setTelegramWebhook({
        client,
        appOrigin: config.appOrigin,
        secret,
        readLocale: createLocaleReader(db),
      }),
    );
  },
} as const;

/** Commands that read no configuration, so they work before `.env` is complete. */
const standaloneCommands = {
  /** Web Push keys (ADR 0006); they are printed here and nowhere else. */
  'vapid:generate': async (): Promise<string> => {
    const { publicKey, privateKey } = await generateVapidKeys();
    return [
      'New VAPID key pair. Put these three lines into .env, replace the VAPID_SUBJECT value with',
      'mailto:<your e-mail> or an https URL, then restart the backend. Keep the private key secret.',
      'Run this once: new keys invalidate every existing push subscription.',
      '',
      `VAPID_PUBLIC_KEY=${publicKey}`,
      `VAPID_PRIVATE_KEY=${privateKey}`,
      'VAPID_SUBJECT=mailto:<your e-mail>',
    ].join('\n');
  },
} as const;

type CommandName = keyof typeof commands;
type StandaloneCommandName = keyof typeof standaloneCommands;

const isCommandName = (value: string | undefined): value is CommandName =>
  value !== undefined && Object.hasOwn(commands, value);

const isStandaloneCommandName = (value: string | undefined): value is StandaloneCommandName =>
  value !== undefined && Object.hasOwn(standaloneCommands, value);

/** `outer message → cause → root cause`, so wrapped driver errors (e.g. ECONNREFUSED) stay visible. */
const describeErrorChain = (error: unknown): string => {
  const messages: string[] = [];
  let current: unknown = error;
  while (current !== undefined && messages.length < 5) {
    if (current instanceof Error) {
      messages.push(current.message.trim() || current.name);
      current = current.cause;
    } else {
      messages.push(typeof current === 'string' ? current : `non-Error value (${typeof current})`);
      current = undefined;
    }
  }
  return messages.join(' → caused by: ');
};

const commandNames = [...Object.keys(commands), ...Object.keys(standaloneCommands)];
const usage = `Usage: node src/cli.ts <command>\nCommands: ${commandNames.join(', ')}\n`;

const runCommand = async (
  name: CommandName | StandaloneCommandName,
  args: readonly string[],
): Promise<string> => {
  if (isStandaloneCommandName(name)) {
    return standaloneCommands[name]();
  }
  const result = loadConfig(process.env);
  if (!result.ok) {
    process.stderr.write(formatConfigIssues(result.issues));
    process.exit(1);
  }
  return commands[name](result.config, args);
};

const [commandName, ...commandArgs] = process.argv.slice(2);
if (!isCommandName(commandName) && !isStandaloneCommandName(commandName)) {
  process.stderr.write(usage);
  process.exit(2);
}

try {
  const message = await runCommand(commandName, commandArgs);
  process.stdout.write(`${message}\n`);
} catch (error: unknown) {
  process.stderr.write(`${commandName} failed: ${describeErrorChain(error)}\n`);
  process.exitCode = 1;
}
