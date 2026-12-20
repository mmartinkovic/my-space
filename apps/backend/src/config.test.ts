import { createECDH } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { formatConfigIssues, loadConfig } from './config.ts';

const databaseUrl = 'postgres://projectu:dev-password@127.0.0.1:5432/projectu';
const appOrigin = 'http://localhost:3000';
const validEnv = {
  NODE_ENV: 'development',
  APP_ORIGIN: appOrigin,
  DATABASE_URL: databaseUrl,
  WEBAUTHN_RP_ID: 'localhost',
};
const appOriginRule =
  'must be an http(s) origin without path or trailing slash, e.g. https://app.example.com';
const rpIdRule = 'must be a lower-case domain without scheme or port, e.g. app.example.com';
const rpIdOriginRule = 'must be the host of APP_ORIGIN or a parent domain of it';
const setupTokenRule =
  'must be at least 43 characters of [A-Za-z0-9_-], e.g. from `openssl rand -hex 32`';
const setupToken = 'a1b2c3d4'.repeat(8);
const heartbeatUrlRule = 'must be an https URL, e.g. https://hc-ping.com/<uuid>';
const heartbeatUrl = 'https://hc-ping.com/00000000-0000-4000-8000-000000000000';
const gitShaRule = 'must be a lower-case hex git commit hash (7-40 characters) or "unknown"';
const gitSha = '8b5d7283c0ffee8b5d7283c0ffee8b5d7283c0ff';

/** A fixed, valid P-256 pair: the public point is derived from the scalar 0x0101…01. */
const vapidEcdh = createECDH('prime256v1');
vapidEcdh.setPrivateKey(Buffer.alloc(32, 1));
const vapidPublicKey = vapidEcdh.getPublicKey().toString('base64url');
const vapidPrivateKey = vapidEcdh.getPrivateKey().toString('base64url');
const vapidSubject = 'mailto:admin@example.com';
const vapidEnv = {
  VAPID_PUBLIC_KEY: vapidPublicKey,
  VAPID_PRIVATE_KEY: vapidPrivateKey,
  VAPID_SUBJECT: vapidSubject,
};
const vapidPublicKeyRule =
  'must be an uncompressed P-256 public key (65 bytes, unpadded base64url) from `vapid:generate`';
const vapidPrivateKeyRule =
  'must be a P-256 private key (32 bytes, unpadded base64url) from `vapid:generate`';
const vapidSubjectRule = 'must be mailto:<address> or an https URL, e.g. mailto:admin@example.com';
const vapidPairRule =
  'must be the private key of VAPID_PUBLIC_KEY (generate both with `vapid:generate`)';
const vapidPartialRule = 'is required when any VAPID_* variable is set (set all three or none)';
const webhookSecret = 'f0e1d2c3'.repeat(8);
const botToken = '123456:test-Token_value';
const telegramEnv = {
  TELEGRAM_BOT_TOKEN: botToken,
  TELEGRAM_WEBHOOK_SECRET: webhookSecret,
  TELEGRAM_ALLOWED_CHAT_ID: '123456789',
};
const telegramBotTokenRule =
  'must be a bot token from @BotFather: <digits>:<characters of A-Z a-z 0-9 _ ->';
const webhookSecretRule =
  'must be 43-256 characters of [A-Za-z0-9_-], e.g. from `openssl rand -hex 32`';
const telegramChatIdRule = 'must be the numeric id of a private chat (a positive integer)';
const footballDataApiToken = '0123456789abcdef'.repeat(2);
const footballDataApiTokenRule =
  'must be the API token from football-data.org: printable ASCII characters without spaces';

describe('loadConfig', () => {
  it('applies defaults for optional variables', () => {
    expect(loadConfig(validEnv)).toEqual({
      ok: true,
      config: {
        nodeEnv: 'development',
        logLevel: 'info',
        backendHost: '127.0.0.1',
        backendPort: 4000,
        backendRoles: ['api', 'worker'],
        appOrigin,
        trustProxyCidrs: [],
        databaseUrl,
        webauthnRpId: 'localhost',
        webauthnRpName: 'Dashboard',
        setupToken: undefined,
        healthchecksHeartbeatUrl: undefined,
        gitSha: undefined,
        vapid: undefined,
        telegramBotToken: undefined,
        telegramAllowedChatId: undefined,
        telegramWebhook: undefined,
        footballDataApiToken: undefined,
      },
    });
  });

  it('reads explicit values', () => {
    expect(
      loadConfig({
        NODE_ENV: 'production',
        LOG_LEVEL: 'warn',
        BACKEND_HOST: '0.0.0.0',
        BACKEND_PORT: '4100',
        BACKEND_ROLES: 'worker',
        APP_ORIGIN: 'https://app.example.com',
        TRUST_PROXY_CIDRS: '172.18.0.0/16',
        DATABASE_URL: 'postgresql://app:secret@postgres:5432/projectu',
        WEBAUTHN_RP_ID: 'example.com',
        WEBAUTHN_RP_NAME: 'My space',
        SETUP_TOKEN: setupToken,
        HEALTHCHECKS_HEARTBEAT_URL: heartbeatUrl,
        GIT_SHA: gitSha,
        ...vapidEnv,
        ...telegramEnv,
        FOOTBALL_DATA_API_TOKEN: footballDataApiToken,
      }),
    ).toEqual({
      ok: true,
      config: {
        nodeEnv: 'production',
        logLevel: 'warn',
        backendHost: '0.0.0.0',
        backendPort: 4100,
        backendRoles: ['worker'],
        appOrigin: 'https://app.example.com',
        trustProxyCidrs: ['172.18.0.0/16'],
        databaseUrl: 'postgresql://app:secret@postgres:5432/projectu',
        webauthnRpId: 'example.com',
        webauthnRpName: 'My space',
        setupToken,
        healthchecksHeartbeatUrl: heartbeatUrl,
        gitSha,
        vapid: { publicKey: vapidPublicKey, privateKey: vapidPrivateKey, subject: vapidSubject },
        telegramBotToken: botToken,
        telegramAllowedChatId: 123_456_789,
        telegramWebhook: { secret: webhookSecret, allowedChatId: 123_456_789 },
        footballDataApiToken,
      },
    });
  });

  it.each([
    [{ ...validEnv, NODE_ENV: undefined }, 'NODE_ENV', 'is required'],
    [{ ...validEnv, NODE_ENV: '' }, 'NODE_ENV', 'is required'],
    [
      { ...validEnv, NODE_ENV: 'staging' },
      'NODE_ENV',
      'must be one of: development, test, production',
    ],
    [{ ...validEnv, DATABASE_URL: undefined }, 'DATABASE_URL', 'is required'],
    [{ ...validEnv, APP_ORIGIN: undefined }, 'APP_ORIGIN', 'is required'],
    [{ ...validEnv, APP_ORIGIN: 'app.example.com' }, 'APP_ORIGIN', appOriginRule],
    [{ ...validEnv, APP_ORIGIN: 'ftp://app.example.com' }, 'APP_ORIGIN', appOriginRule],
    [{ ...validEnv, APP_ORIGIN: 'https://app.example.com/' }, 'APP_ORIGIN', appOriginRule],
    [{ ...validEnv, APP_ORIGIN: 'https://app.example.com/app' }, 'APP_ORIGIN', appOriginRule],
    [{ ...validEnv, APP_ORIGIN: 'https://APP.example.com' }, 'APP_ORIGIN', appOriginRule],
    [
      { ...validEnv, DATABASE_URL: 'mysql://u:p@db/projectu' },
      'DATABASE_URL',
      'must be a postgres:// URL, e.g. postgres://projectu:<password>@127.0.0.1:5432/projectu',
    ],
    [
      { ...validEnv, DATABASE_URL: 'projectu' },
      'DATABASE_URL',
      'must be a postgres:// URL, e.g. postgres://projectu:<password>@127.0.0.1:5432/projectu',
    ],
    [
      { ...validEnv, LOG_LEVEL: 'verbose' },
      'LOG_LEVEL',
      'must be one of: trace, debug, info, warn, error',
    ],
    [
      { ...validEnv, BACKEND_HOST: 'localhost' },
      'BACKEND_HOST',
      'must be an IPv4 address, e.g. 127.0.0.1 or 0.0.0.0',
    ],
    [
      { ...validEnv, BACKEND_PORT: 'abc' },
      'BACKEND_PORT',
      'must be an integer between 1 and 65535',
    ],
    [{ ...validEnv, BACKEND_PORT: '0' }, 'BACKEND_PORT', 'must be an integer between 1 and 65535'],
    [
      { ...validEnv, BACKEND_PORT: '70000' },
      'BACKEND_PORT',
      'must be an integer between 1 and 65535',
    ],
    [
      { ...validEnv, BACKEND_ROLES: 'api,scheduler' },
      'BACKEND_ROLES',
      'must be a comma-separated list of: api, worker',
    ],
    [
      { ...validEnv, BACKEND_ROLES: ' , ' },
      'BACKEND_ROLES',
      'must be a comma-separated list of: api, worker',
    ],
    [
      { ...validEnv, TRUST_PROXY_CIDRS: '172.18.0.0/16,caddy,10.0.0.1' },
      'TRUST_PROXY_CIDRS',
      'must be a comma-separated list of CIDRs, e.g. 172.18.0.0/16 (empty = none)',
    ],
    [{ ...validEnv, WEBAUTHN_RP_ID: undefined }, 'WEBAUTHN_RP_ID', 'is required'],
    [{ ...validEnv, WEBAUTHN_RP_ID: 'https://localhost' }, 'WEBAUTHN_RP_ID', rpIdRule],
    [{ ...validEnv, WEBAUTHN_RP_ID: 'localhost:3000' }, 'WEBAUTHN_RP_ID', rpIdRule],
    [{ ...validEnv, WEBAUTHN_RP_ID: 'LOCALHOST' }, 'WEBAUTHN_RP_ID', rpIdRule],
    [{ ...validEnv, WEBAUTHN_RP_ID: '.example.com' }, 'WEBAUTHN_RP_ID', rpIdRule],
    [
      { ...validEnv, APP_ORIGIN: 'http://127.0.0.1:3000', WEBAUTHN_RP_ID: '127.0.0.1' },
      'WEBAUTHN_RP_ID',
      rpIdRule,
    ],
    [{ ...validEnv, WEBAUTHN_RP_ID: 'example.com' }, 'WEBAUTHN_RP_ID', rpIdOriginRule],
    [
      { ...validEnv, APP_ORIGIN: 'https://app.example.com', WEBAUTHN_RP_ID: 'ple.com' },
      'WEBAUTHN_RP_ID',
      rpIdOriginRule,
    ],
    [
      { ...validEnv, APP_ORIGIN: 'https://example.com', WEBAUTHN_RP_ID: 'app.example.com' },
      'WEBAUTHN_RP_ID',
      rpIdOriginRule,
    ],
    [
      { ...validEnv, WEBAUTHN_RP_NAME: 'x'.repeat(65) },
      'WEBAUTHN_RP_NAME',
      'must be 1-64 characters',
    ],
    [{ ...validEnv, SETUP_TOKEN: 'a'.repeat(42) }, 'SETUP_TOKEN', setupTokenRule],
    [{ ...validEnv, SETUP_TOKEN: `${'a'.repeat(43)}+` }, 'SETUP_TOKEN', setupTokenRule],
    [
      { ...validEnv, HEALTHCHECKS_HEARTBEAT_URL: 'hc-ping.com/abc' },
      'HEALTHCHECKS_HEARTBEAT_URL',
      heartbeatUrlRule,
    ],
    [
      { ...validEnv, HEALTHCHECKS_HEARTBEAT_URL: 'http://hc-ping.com/abc' },
      'HEALTHCHECKS_HEARTBEAT_URL',
      heartbeatUrlRule,
    ],
    [{ ...validEnv, GIT_SHA: '8b5d72' }, 'GIT_SHA', gitShaRule],
    [{ ...validEnv, GIT_SHA: gitSha.toUpperCase() }, 'GIT_SHA', gitShaRule],
    [{ ...validEnv, GIT_SHA: `${gitSha}0` }, 'GIT_SHA', gitShaRule],
    [{ ...validEnv, GIT_SHA: 'main' }, 'GIT_SHA', gitShaRule],
  ])('%j → %s %s', (env, variable, message) => {
    expect(loadConfig(env)).toEqual({ ok: false, issues: [{ variable, message }] });
  });

  it('reports every problem at once', () => {
    const result = loadConfig({ BACKEND_PORT: 'abc' });
    expect(result.ok ? [] : result.issues.map((issue) => issue.variable)).toEqual([
      'NODE_ENV',
      'BACKEND_PORT',
      'APP_ORIGIN',
      'DATABASE_URL',
      'WEBAUTHN_RP_ID',
    ]);
  });

  it('accepts the RP ID of a subdomain origin', () => {
    const result = loadConfig({
      ...validEnv,
      APP_ORIGIN: 'https://app.example.com',
      WEBAUTHN_RP_ID: 'app.example.com',
    });
    expect(result.ok && result.config.webauthnRpId).toBe('app.example.com');
  });

  it.each([
    ['8b5d728', '8b5d728'],
    ['unknown', undefined],
    ['', undefined],
  ])('reads GIT_SHA %j as %j', (value, expected) => {
    const result = loadConfig({ ...validEnv, GIT_SHA: value });
    expect(result.ok ? result.config.gitSha : 'invalid').toBe(expected);
  });

  it.each([
    ['empty', { VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '' }],
    ['unset', {}],
  ])('disables Web Push when every VAPID variable is %s', (_case, vapid) => {
    const result = loadConfig({ ...validEnv, ...vapid });
    expect(result.ok ? result.config.vapid : 'invalid').toBeUndefined();
  });

  it.each(['mailto:admin@example.com', 'https://app.example.com/contact'])(
    'accepts the VAPID subject %s',
    (subject) => {
      const result = loadConfig({ ...validEnv, ...vapidEnv, VAPID_SUBJECT: subject });
      expect(result.ok ? result.config.vapid?.subject : 'invalid').toBe(subject);
    },
  );

  it.each([
    [{ VAPID_SUBJECT: vapidSubject }, ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']],
    [{ VAPID_PUBLIC_KEY: vapidPublicKey }, ['VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']],
    [{ ...vapidEnv, VAPID_PRIVATE_KEY: '' }, ['VAPID_PRIVATE_KEY']],
  ])('rejects the partial VAPID set %j', (vapid, missing) => {
    expect(loadConfig({ ...validEnv, ...vapid })).toEqual({
      ok: false,
      issues: missing.map((variable) => ({ variable, message: vapidPartialRule })),
    });
  });

  it.each([
    [{ VAPID_PUBLIC_KEY: vapidPublicKey.slice(0, -1) }, 'VAPID_PUBLIC_KEY', vapidPublicKeyRule],
    [{ VAPID_PUBLIC_KEY: `${vapidPublicKey}=` }, 'VAPID_PUBLIC_KEY', vapidPublicKeyRule],
    [{ VAPID_PUBLIC_KEY: `A${vapidPublicKey.slice(1)}` }, 'VAPID_PUBLIC_KEY', vapidPublicKeyRule],
    [{ VAPID_PRIVATE_KEY: `${vapidPrivateKey}A` }, 'VAPID_PRIVATE_KEY', vapidPrivateKeyRule],
    [
      { VAPID_PRIVATE_KEY: Buffer.alloc(32, 1).toString('base64') },
      'VAPID_PRIVATE_KEY',
      vapidPrivateKeyRule,
    ],
    [
      { VAPID_PRIVATE_KEY: Buffer.alloc(32, 2).toString('base64url') },
      'VAPID_PRIVATE_KEY',
      vapidPairRule,
    ],
    [{ VAPID_SUBJECT: 'admin@example.com' }, 'VAPID_SUBJECT', vapidSubjectRule],
    [{ VAPID_SUBJECT: 'mailto:<your e-mail>' }, 'VAPID_SUBJECT', vapidSubjectRule],
    [{ VAPID_SUBJECT: 'http://app.example.com' }, 'VAPID_SUBJECT', vapidSubjectRule],
  ])('rejects VAPID %j → %s %s', (vapid, variable, message) => {
    expect(loadConfig({ ...validEnv, ...vapidEnv, ...vapid })).toEqual({
      ok: false,
      issues: [{ variable, message }],
    });
  });

  it('reports a malformed VAPID key without the partial-set rule', () => {
    expect(loadConfig({ ...validEnv, VAPID_PUBLIC_KEY: 'abc' })).toEqual({
      ok: false,
      issues: [{ variable: 'VAPID_PUBLIC_KEY', message: vapidPublicKeyRule }],
    });
  });

  it.each([
    ['both are unset', {}],
    ['both are empty', { TELEGRAM_WEBHOOK_SECRET: '', TELEGRAM_ALLOWED_CHAT_ID: '' }],
    ['the chat id is not known yet', { TELEGRAM_WEBHOOK_SECRET: webhookSecret }],
    ['the secret is missing', { TELEGRAM_ALLOWED_CHAT_ID: '123456789' }],
  ])('disables the Telegram webhook when %s', (_case, telegram) => {
    const result = loadConfig({ ...validEnv, ...telegram });
    expect(result.ok ? result.config.telegramWebhook : 'invalid').toBeUndefined();
  });

  it('reads the bot token and the chat id without a webhook secret', () => {
    expect(loadConfig({ ...validEnv, ...telegramEnv, TELEGRAM_WEBHOOK_SECRET: '' })).toMatchObject({
      ok: true,
      config: {
        telegramBotToken: botToken,
        telegramAllowedChatId: 123_456_789,
        telegramWebhook: undefined,
      },
    });
  });

  it('treats an empty bot token as not set', () => {
    expect(loadConfig({ ...validEnv, ...telegramEnv, TELEGRAM_BOT_TOKEN: '' })).toMatchObject({
      ok: true,
      config: { telegramBotToken: undefined },
    });
  });

  it.each([
    ['TELEGRAM_BOT_TOKEN', 'test-Token_value', telegramBotTokenRule],
    ['TELEGRAM_BOT_TOKEN', '123456:', telegramBotTokenRule],
    ['TELEGRAM_BOT_TOKEN', '123456:abc/../getMe', telegramBotTokenRule],
    ['TELEGRAM_BOT_TOKEN', '123456:abc def', telegramBotTokenRule],
    ['TELEGRAM_WEBHOOK_SECRET', 'a'.repeat(42), webhookSecretRule],
    ['TELEGRAM_WEBHOOK_SECRET', 'a'.repeat(257), webhookSecretRule],
    ['TELEGRAM_WEBHOOK_SECRET', `${webhookSecret}+`, webhookSecretRule],
    ['TELEGRAM_ALLOWED_CHAT_ID', '0', telegramChatIdRule],
    ['TELEGRAM_ALLOWED_CHAT_ID', '-1001234567890', telegramChatIdRule],
    ['TELEGRAM_ALLOWED_CHAT_ID', '12.5', telegramChatIdRule],
    ['TELEGRAM_ALLOWED_CHAT_ID', '9999999999999999', telegramChatIdRule],
    ['TELEGRAM_ALLOWED_CHAT_ID', '@owner', telegramChatIdRule],
  ])('rejects %s=%s', (variable, value, message) => {
    expect(loadConfig({ ...validEnv, ...telegramEnv, [variable]: value })).toEqual({
      ok: false,
      issues: [{ variable, message }],
    });
  });

  it.each([`${footballDataApiToken} `, `${footballDataApiToken}\n`, 'tokeň'])(
    'rejects a football-data.org token that cannot be a header value: %j',
    (value) => {
      expect(loadConfig({ ...validEnv, FOOTBALL_DATA_API_TOKEN: value })).toEqual({
        ok: false,
        issues: [{ variable: 'FOOTBALL_DATA_API_TOKEN', message: footballDataApiTokenRule }],
      });
    },
  );

  it('never echoes received values in issues', () => {
    const secretLike = 'p4ssw0rd-should-not-appear';
    const result = loadConfig({
      SETUP_TOKEN: `${secretLike}+`,
      NODE_ENV: secretLike,
      BACKEND_PORT: secretLike,
      DATABASE_URL: `mysql://u:${secretLike}@db/x`,
      VAPID_PRIVATE_KEY: secretLike,
      VAPID_SUBJECT: `mailto:${secretLike}`,
      TELEGRAM_BOT_TOKEN: secretLike,
      TELEGRAM_WEBHOOK_SECRET: secretLike,
      TELEGRAM_ALLOWED_CHAT_ID: secretLike,
      FOOTBALL_DATA_API_TOKEN: `${secretLike} `,
    });
    expect(JSON.stringify(result)).not.toContain(secretLike);
  });

  it('never echoes a mismatched VAPID private key', () => {
    const otherPrivateKey = Buffer.alloc(32, 2).toString('base64url');
    const result = loadConfig({ ...validEnv, ...vapidEnv, VAPID_PRIVATE_KEY: otherPrivateKey });
    expect(JSON.stringify(result)).not.toContain(otherPrivateKey);
  });
});

describe('formatConfigIssues', () => {
  it('lists each variable on its own line', () => {
    expect(
      formatConfigIssues([
        { variable: 'NODE_ENV', message: 'is required' },
        { variable: 'BACKEND_PORT', message: 'must be an integer between 1 and 65535' },
      ]),
    ).toBe(
      [
        'Invalid environment configuration (see .env.example):',
        '  - NODE_ENV: is required',
        '  - BACKEND_PORT: must be an integer between 1 and 65535',
        '',
      ].join('\n'),
    );
  });
});
