import { describe, expect, it } from 'vitest';
import { formatConfigIssues, loadConfig } from './config.ts';

const databaseUrl = 'postgres://projectu:dev-password@127.0.0.1:5432/projectu';
const appOrigin = 'http://localhost:3000';
const validEnv = { NODE_ENV: 'development', APP_ORIGIN: appOrigin, DATABASE_URL: databaseUrl };
const appOriginRule =
  'must be an http(s) origin without path or trailing slash, e.g. https://app.example.com';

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
      },
    });
  });

  it.each([
    [{ APP_ORIGIN: appOrigin, DATABASE_URL: databaseUrl }, 'NODE_ENV', 'is required'],
    [{ ...validEnv, NODE_ENV: '' }, 'NODE_ENV', 'is required'],
    [
      { ...validEnv, NODE_ENV: 'staging' },
      'NODE_ENV',
      'must be one of: development, test, production',
    ],
    [{ NODE_ENV: 'development', APP_ORIGIN: appOrigin }, 'DATABASE_URL', 'is required'],
    [{ NODE_ENV: 'development', DATABASE_URL: databaseUrl }, 'APP_ORIGIN', 'is required'],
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
    ]);
  });

  it('never echoes received values in issues', () => {
    const secretLike = 'p4ssw0rd-should-not-appear';
    const result = loadConfig({
      NODE_ENV: secretLike,
      BACKEND_PORT: secretLike,
      DATABASE_URL: `mysql://u:${secretLike}@db/x`,
    });
    expect(JSON.stringify(result)).not.toContain(secretLike);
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
