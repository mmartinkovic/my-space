import { z } from 'zod';
import { isTelegramBotToken } from './integrations/telegram/client.ts';
import { isVapidKeyPair, isVapidPrivateKey, isVapidPublicKey } from './modules/push/vapid.ts';
import { backendRoles, backendRolesSchema, cidrListSchema } from './roles.ts';

const nodeEnvs = ['development', 'test', 'production'] as const;
const logLevels = ['trace', 'debug', 'info', 'warn', 'error'] as const;

/** `KEY=` in an env file means "not set". */
const emptyToUndefined = (value: unknown): unknown => (value === '' ? undefined : value);

const ruleMessage = (rule: string) => (issue: { input: unknown }) =>
  issue.input === undefined ? 'is required' : rule;

const appOriginRule =
  'must be an http(s) origin without path or trailing slash, e.g. https://app.example.com';

const rpIdRule = 'must be a lower-case domain without scheme or port, e.g. app.example.com';
const rpIdOriginRule = 'must be the host of APP_ORIGIN or a parent domain of it';
/** Dot-separated DNS labels; the last one starts with a letter, so IP addresses are rejected. */
const rpIdPattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z](?:[a-z0-9-]*[a-z0-9])?$/;

const rpNameRule = 'must be 1-64 characters';

/** 32 random bytes are 43 characters in base64url and 64 in hex (SECURITY.md §2, S3). */
const setupTokenMinLength = 43;
const setupTokenRule = `must be at least ${String(setupTokenMinLength)} characters of [A-Za-z0-9_-], e.g. from \`openssl rand -hex 32\``;

const heartbeatUrlRule = 'must be an https URL, e.g. https://hc-ping.com/<uuid>';

const gitShaRule = 'must be a lower-case hex git commit hash (7-40 characters) or "unknown"';
/** What the Dockerfile sets when the image was built without `--build-arg GIT_SHA=…`. */
const unknownGitSha = 'unknown';

const vapidPublicKeyRule =
  'must be an uncompressed P-256 public key (65 bytes, unpadded base64url) from `vapid:generate`';
const vapidPrivateKeyRule =
  'must be a P-256 private key (32 bytes, unpadded base64url) from `vapid:generate`';
const vapidSubjectRule = 'must be mailto:<address> or an https URL, e.g. mailto:admin@example.com';
const vapidPairRule =
  'must be the private key of VAPID_PUBLIC_KEY (generate both with `vapid:generate`)';
const vapidPartialRule = 'is required when any VAPID_* variable is set (set all three or none)';
const vapidVariables = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'] as const;
const vapidVariableSet = new Set<PropertyKey>(vapidVariables);

const telegramBotTokenRule =
  'must be a bot token from @BotFather: <digits>:<characters of A-Z a-z 0-9 _ ->';
/** 32 random bytes in base64url or hex; 256 characters is Telegram's limit for `secret_token`. */
const webhookSecretRule =
  'must be 43-256 characters of [A-Za-z0-9_-], e.g. from `openssl rand -hex 32`';
const telegramChatIdRule = 'must be the numeric id of a private chat (a positive integer)';

/** Goes into a request header, so other characters would make every request fail. */
const footballDataApiTokenRule =
  'must be the API token from football-data.org: printable ASCII characters without spaces';

/** RFC 8292 §2.1: the `sub` claim is a `mailto:` or `https:` contact URI. */
const isVapidSubject = (value: string): boolean => {
  if (value.startsWith('mailto:')) {
    return z.email().safeParse(value.slice('mailto:'.length)).success;
  }
  return URL.canParse(value) && new URL(value).protocol === 'https:';
};

/** WebAuthn: the RP ID must equal the origin's host or be a parent domain of it. */
const isRpIdOfOrigin = ({ rpId, origin }: { readonly rpId: string; readonly origin: string }) => {
  const host = new URL(origin).hostname;
  return host === rpId || host.endsWith(`.${rpId}`);
};

const envSchema = z
  .object({
    NODE_ENV: z.preprocess(
      emptyToUndefined,
      z.enum(nodeEnvs, { error: ruleMessage(`must be one of: ${nodeEnvs.join(', ')}`) }),
    ),
    LOG_LEVEL: z.preprocess(
      emptyToUndefined,
      z
        .enum(logLevels, { error: ruleMessage(`must be one of: ${logLevels.join(', ')}`) })
        .default('info'),
    ),
    BACKEND_HOST: z.preprocess(
      emptyToUndefined,
      z
        .ipv4({ error: ruleMessage('must be an IPv4 address, e.g. 127.0.0.1 or 0.0.0.0') })
        .default('127.0.0.1'),
    ),
    BACKEND_PORT: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: ruleMessage('must be an integer between 1 and 65535') })
        .regex(/^\d{1,5}$/, { error: 'must be an integer between 1 and 65535' })
        .transform(Number)
        .pipe(
          z
            .number()
            .int()
            .min(1, { error: 'must be an integer between 1 and 65535' })
            .max(65_535, { error: 'must be an integer between 1 and 65535' }),
        )
        .default(4000),
    ),
    BACKEND_ROLES: z.preprocess(
      emptyToUndefined,
      z.string().default(backendRoles.join(',')).pipe(backendRolesSchema),
    ),
    APP_ORIGIN: z.preprocess(
      emptyToUndefined,
      z
        .url({ protocol: /^https?$/, error: ruleMessage(appOriginRule) })
        // Runs even when the URL check already failed, hence the parse guard.
        .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
          error: appOriginRule,
        }),
    ),
    TRUST_PROXY_CIDRS: z.preprocess(emptyToUndefined, z.string().default('').pipe(cidrListSchema)),
    DATABASE_URL: z.preprocess(
      emptyToUndefined,
      z.url({
        protocol: /^postgres(ql)?$/,
        error: ruleMessage(
          'must be a postgres:// URL, e.g. postgres://projectu:<password>@127.0.0.1:5432/projectu',
        ),
      }),
    ),
    WEBAUTHN_RP_ID: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: ruleMessage(rpIdRule) })
        .max(253, { error: rpIdRule })
        .regex(rpIdPattern, { error: rpIdRule }),
    ),
    WEBAUTHN_RP_NAME: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: ruleMessage(rpNameRule) })
        .max(64, { error: rpNameRule })
        .default('Dashboard'),
    ),
    SETUP_TOKEN: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: setupTokenRule })
        .min(setupTokenMinLength, { error: setupTokenRule })
        .regex(/^[A-Za-z0-9_-]+$/, { error: setupTokenRule })
        .optional(),
    ),
    HEALTHCHECKS_HEARTBEAT_URL: z.preprocess(
      emptyToUndefined,
      z.url({ protocol: /^https$/, error: heartbeatUrlRule }).optional(),
    ),
    GIT_SHA: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: gitShaRule })
        .regex(/^(?:[0-9a-f]{7,40}|unknown)$/, { error: gitShaRule })
        .transform((value) => (value === unknownGitSha ? undefined : value))
        .optional(),
    ),
    VAPID_PUBLIC_KEY: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: vapidPublicKeyRule })
        .refine(isVapidPublicKey, { error: vapidPublicKeyRule })
        .optional(),
    ),
    VAPID_PRIVATE_KEY: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: vapidPrivateKeyRule })
        .refine(isVapidPrivateKey, { error: vapidPrivateKeyRule })
        .optional(),
    ),
    VAPID_SUBJECT: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: vapidSubjectRule })
        .refine(isVapidSubject, { error: vapidSubjectRule })
        .optional(),
    ),
    TELEGRAM_BOT_TOKEN: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: telegramBotTokenRule })
        .refine(isTelegramBotToken, { error: telegramBotTokenRule })
        .optional(),
    ),
    TELEGRAM_WEBHOOK_SECRET: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: webhookSecretRule })
        .regex(/^[A-Za-z0-9_-]{43,256}$/, { error: webhookSecretRule })
        .optional(),
    ),
    TELEGRAM_ALLOWED_CHAT_ID: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: telegramChatIdRule })
        // Telegram ids have at most 52 significant bits, so 16 digits always suffice.
        .regex(/^[1-9]\d{0,15}$/, { error: telegramChatIdRule })
        .transform(Number)
        .pipe(z.number().int({ error: telegramChatIdRule }))
        .optional(),
    ),
    FOOTBALL_DATA_API_TOKEN: z.preprocess(
      emptyToUndefined,
      z
        .string({ error: footballDataApiTokenRule })
        .regex(/^[!-~]+$/, { error: footballDataApiTokenRule })
        .optional(),
    ),
  })
  .superRefine(
    (env, context) => {
      const missing = vapidVariables.filter((variable) => env[variable] === undefined);
      if (missing.length > 0 && missing.length < vapidVariables.length) {
        for (const variable of missing) {
          context.addIssue({ code: 'custom', path: [variable], message: vapidPartialRule });
        }
        return;
      }
      const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
      if (
        publicKey !== undefined &&
        privateKey !== undefined &&
        !isVapidKeyPair({ publicKey, privateKey })
      ) {
        context.addIssue({ code: 'custom', path: ['VAPID_PRIVATE_KEY'], message: vapidPairRule });
      }
    },
    {
      // Cross-field rule over the VAPID variables only, once each of them parsed on its own.
      when: (payload) =>
        !payload.issues.some((issue) => {
          const variable = issue.path?.[0];
          return variable !== undefined && vapidVariableSet.has(variable);
        }),
    },
  )
  .refine((env) => isRpIdOfOrigin({ rpId: env.WEBAUTHN_RP_ID, origin: env.APP_ORIGIN }), {
    path: ['WEBAUTHN_RP_ID'],
    error: rpIdOriginRule,
    // Cross-field rule: only meaningful (and safe to run) once every variable parsed.
    when: (payload) => payload.issues.length === 0,
  })
  .transform((env) => ({
    nodeEnv: env.NODE_ENV,
    logLevel: env.LOG_LEVEL,
    backendHost: env.BACKEND_HOST,
    backendPort: env.BACKEND_PORT,
    backendRoles: env.BACKEND_ROLES,
    appOrigin: env.APP_ORIGIN,
    trustProxyCidrs: env.TRUST_PROXY_CIDRS,
    databaseUrl: env.DATABASE_URL,
    webauthnRpId: env.WEBAUTHN_RP_ID,
    webauthnRpName: env.WEBAUTHN_RP_NAME,
    /** `undefined` = only a reset token from `auth:reset` opens setup (SECURITY.md §3 (5)). */
    setupToken: env.SETUP_TOKEN,
    /** `undefined` = no heartbeat job. Anyone who knows the URL can fake a ping: never log it. */
    healthchecksHeartbeatUrl: env.HEALTHCHECKS_HEARTBEAT_URL,
    /** Commit the image was built from (set by the Dockerfile); `undefined` = unknown. */
    gitSha: env.GIT_SHA,
    /** `undefined` = Web Push disabled. The private key signs push requests: never log it. */
    vapid:
      env.VAPID_PUBLIC_KEY !== undefined &&
      env.VAPID_PRIVATE_KEY !== undefined &&
      env.VAPID_SUBJECT !== undefined
        ? {
            publicKey: env.VAPID_PUBLIC_KEY,
            privateKey: env.VAPID_PRIVATE_KEY,
            subject: env.VAPID_SUBJECT,
          }
        : undefined,
    /** `undefined` = the bot sends nothing. Whoever has the token controls the bot: never log it. */
    telegramBotToken: env.TELEGRAM_BOT_TOKEN,
    /** The only chat the bot writes to; `undefined` while the bot is being set up. */
    telegramAllowedChatId: env.TELEGRAM_ALLOWED_CHAT_ID,
    /**
     * `undefined` = no webhook route. One variable alone is no error: while the bot is being set
     * up, the secret exists before the chat id is known. The secret authenticates Telegram: never
     * log it.
     */
    telegramWebhook:
      env.TELEGRAM_WEBHOOK_SECRET !== undefined && env.TELEGRAM_ALLOWED_CHAT_ID !== undefined
        ? { secret: env.TELEGRAM_WEBHOOK_SECRET, allowedChatId: env.TELEGRAM_ALLOWED_CHAT_ID }
        : undefined,
    /** `undefined` = no football sync. Secret: never log it. */
    footballDataApiToken: env.FOOTBALL_DATA_API_TOKEN,
  }));

/**
 * Human-readable rule per variable for issues raised inside nested schemas (list items, pipes),
 * so the message never depends on (or echoes) the received value.
 */
const nestedRuleMessages: Readonly<Partial<Record<string, string>>> = {
  BACKEND_ROLES: `must be a comma-separated list of: ${backendRoles.join(', ')}`,
  TRUST_PROXY_CIDRS: 'must be a comma-separated list of CIDRs, e.g. 172.18.0.0/16 (empty = none)',
};

export type Config = z.output<typeof envSchema>;

export type ConfigIssue = { readonly variable: string; readonly message: string };

export type ConfigResult =
  | { readonly ok: true; readonly config: Config }
  | { readonly ok: false; readonly issues: readonly ConfigIssue[] };

/**
 * Validates environment variables. Issues name the variable and the rule only — never the
 * received value, so secrets cannot leak into logs or terminal output.
 */
export const loadConfig = (env: Readonly<Record<string, string | undefined>>): ConfigResult => {
  const parsed = envSchema.safeParse(env);
  if (parsed.success) {
    return { ok: true, config: parsed.data };
  }
  const issues = parsed.error.issues.map((issue): ConfigIssue => {
    const variable = String(issue.path[0] ?? '');
    return { variable, message: nestedRuleMessages[variable] ?? issue.message };
  });
  const unique = issues.filter(
    (issue, index) =>
      issues.findIndex(
        (other) => other.variable === issue.variable && other.message === issue.message,
      ) === index,
  );
  return { ok: false, issues: unique };
};

export const formatConfigIssues = (issues: readonly ConfigIssue[]): string =>
  [
    'Invalid environment configuration (see .env.example):',
    ...issues.map((issue) => `  - ${issue.variable}: ${issue.message}`),
    '',
  ].join('\n');
