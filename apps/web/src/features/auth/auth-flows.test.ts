import { cookieAuth, createApiClient, type FetchLike } from '@projectu/core-api-client';
import {
  authEventIdSchema,
  passkeyIdSchema,
  sessionIdSchema,
  type AuthenticationOptions,
  type AuthenticationResponse,
  type AuthEvent,
  type Passkey,
  type RegistrationOptions,
  type RegistrationResponse,
  type Session,
} from '@projectu/core-schemas';
import { describe, expect, it, vi } from 'vitest';
import {
  createAuthEventLog,
  createAuthFlows,
  createPasskeyManagement,
  createRecoveryCodeManagement,
  createSessionManagement,
  createSignOut,
  type PasskeyCeremonies,
} from './auth-flows.ts';
import type { CeremonyFailure } from './passkey-ceremony.ts';

type Reply = { readonly status: number; readonly body?: unknown };
type Sent = { readonly url: string; readonly body: unknown };

const authenticationOptions: AuthenticationOptions = {
  challenge: 'Y2hhbGxlbmdl',
  rpId: 'localhost',
  userVerification: 'required',
};

const registrationOptions: RegistrationOptions = {
  challenge: 'Y2hhbGxlbmdl',
  rp: { name: 'My Space', id: 'localhost' },
  user: { id: 'dXNlcg', name: 'owner', displayName: 'Owner' },
  pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
};

const assertion: AuthenticationResponse = {
  id: 'Y3JlZA',
  rawId: 'Y3JlZA',
  type: 'public-key',
  response: { clientDataJSON: 'e30', authenticatorData: 'YXV0aA', signature: 'c2ln' },
  clientExtensionResults: {},
};

const attestation: RegistrationResponse = {
  id: 'Y3JlZA',
  rawId: 'Y3JlZA',
  type: 'public-key',
  response: { clientDataJSON: 'e30', attestationObject: 'o2Nm', transports: ['internal'] },
  clientExtensionResults: {},
};

const recoveryCodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map(
  (letter) => `ABCD-EFGH-IJKL-MNO${letter}`,
);

const cancelled: CeremonyFailure = { kind: 'ceremony', reason: 'cancelled', cause: undefined };

const apiError = (status: number, code: string): Reply => ({
  status,
  body: { error: { code, message: code } },
});

/** Flows over a real API client whose `fetch` answers per URL and records what was sent. */
const setup = ({
  replies,
  ceremonies = {},
}: {
  replies: Readonly<Record<string, Reply>>;
  ceremonies?: Partial<PasskeyCeremonies>;
}) => {
  const sent: Sent[] = [];
  const methods: string[] = [];
  const fetch: FetchLike = (url, request) => {
    const body: unknown = request.body === undefined ? undefined : JSON.parse(request.body);
    sent.push({ url, body });
    methods.push(request.method);
    const reply = replies[url];
    if (reply === undefined) return Promise.reject(new TypeError('Failed to fetch'));
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      text: () => Promise.resolve(reply.body === undefined ? '' : JSON.stringify(reply.body)),
    });
  };
  const createPasskey = vi.fn<PasskeyCeremonies['createPasskey']>(() =>
    Promise.resolve({ ok: true, response: attestation }),
  );
  const getPasskey = vi.fn<PasskeyCeremonies['getPasskey']>(() =>
    Promise.resolve({ ok: true, response: assertion }),
  );
  const api = createApiClient({ baseUrl: '', auth: cookieAuth, fetch });
  const flows = createAuthFlows({ api, ceremonies: { createPasskey, getPasskey, ...ceremonies } });
  const passkeys = createPasskeyManagement({ api, ceremonies: { createPasskey, ...ceremonies } });
  const codes = createRecoveryCodeManagement({ api });
  const sessions = createSessionManagement({ api });
  const events = createAuthEventLog({ api });
  const signOut = createSignOut({ api });
  return {
    flows,
    passkeys,
    codes,
    sessions,
    events,
    signOut,
    sent,
    methods,
    createPasskey,
    getPasskey,
  };
};

describe('login', () => {
  const replies = {
    '/api/auth/login/options': { status: 200, body: authenticationOptions },
    '/api/auth/login/verify': { status: 204 },
  };

  it('asks for options, runs the passkey prompt and sends the assertion', async () => {
    const { flows, sent, getPasskey } = setup({ replies });

    const result = await flows.login();

    expect(result).toEqual({ ok: true, data: undefined });
    expect(getPasskey).toHaveBeenCalledWith(authenticationOptions);
    expect(sent).toEqual([
      { url: '/api/auth/login/options', body: {} },
      { url: '/api/auth/login/verify', body: { response: assertion } },
    ]);
  });

  it('stops before the prompt when the options are refused', async () => {
    const { flows, sent, getPasskey } = setup({
      replies: { ...replies, '/api/auth/login/options': apiError(429, 'rate-limited') },
    });

    const result = await flows.login();

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'rate-limited' } });
    expect(getPasskey).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
  });

  it('returns a failed prompt without calling verify', async () => {
    const { flows, sent } = setup({
      replies,
      ceremonies: { getPasskey: () => Promise.resolve({ ok: false, error: cancelled }) },
    });

    const result = await flows.login();

    expect(result).toEqual({ ok: false, error: cancelled });
    expect(sent.map(({ url }) => url)).toEqual(['/api/auth/login/options']);
  });

  it('returns the error of a rejected assertion', async () => {
    const { flows } = setup({
      replies: { ...replies, '/api/auth/login/verify': apiError(400, 'unknown-passkey') },
    });

    const result = await flows.login();

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'unknown-passkey' } });
  });

  it('returns a network failure', async () => {
    const { flows } = setup({ replies: {} });

    const result = await flows.login();

    expect(result).toMatchObject({ ok: false, error: { kind: 'network' } });
  });
});

describe('setup', () => {
  const replies = {
    '/api/auth/setup/options': { status: 200, body: registrationOptions },
    '/api/auth/setup/verify': { status: 200, body: { recoveryCodes } },
  };
  const input = { setupToken: 'token-from-cli', nickname: 'iPhone' };

  it('registers the passkey with the token and answers the recovery codes', async () => {
    const { flows, sent, createPasskey } = setup({ replies });

    const result = await flows.setup(input);

    expect(result).toEqual({ ok: true, data: { recoveryCodes } });
    expect(createPasskey).toHaveBeenCalledWith(registrationOptions);
    expect(sent).toEqual([
      { url: '/api/auth/setup/options', body: { setupToken: 'token-from-cli' } },
      {
        url: '/api/auth/setup/verify',
        body: { setupToken: 'token-from-cli', nickname: 'iPhone', response: attestation },
      },
    ]);
  });

  it.each([
    { status: 401, code: 'invalid-setup-token' },
    { status: 404, code: 'setup-unavailable' },
  ])('stops before the prompt on $status $code', async ({ status, code }) => {
    const { flows, createPasskey } = setup({
      replies: { ...replies, '/api/auth/setup/options': apiError(status, code) },
    });

    const result = await flows.setup(input);

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', status, code } });
    expect(createPasskey).not.toHaveBeenCalled();
  });

  it('returns a failed prompt without calling verify', async () => {
    const failure: CeremonyFailure = { kind: 'ceremony', reason: 'unsupported', cause: undefined };
    const { flows, sent } = setup({
      replies,
      ceremonies: { createPasskey: () => Promise.resolve({ ok: false, error: failure }) },
    });

    const result = await flows.setup(input);

    expect(result).toEqual({ ok: false, error: failure });
    expect(sent.map(({ url }) => url)).toEqual(['/api/auth/setup/options']);
  });

  it('treats a verify answer without the 10 codes as an invalid response', async () => {
    const { flows } = setup({
      replies: {
        ...replies,
        '/api/auth/setup/verify': { status: 200, body: { recoveryCodes: [] } },
      },
    });

    const result = await flows.setup(input);

    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid-response', status: 200 } });
  });
});

describe('recover', () => {
  it('sends the code as typed', async () => {
    const { flows, sent } = setup({ replies: { '/api/auth/recovery': { status: 204 } } });

    const result = await flows.recover('abcd efgh-ijkl mnop');

    expect(result).toEqual({ ok: true, data: undefined });
    expect(sent).toEqual([{ url: '/api/auth/recovery', body: { code: 'abcd efgh-ijkl mnop' } }]);
  });

  it('returns the error of a rejected code', async () => {
    const { flows } = setup({
      replies: { '/api/auth/recovery': apiError(400, 'invalid-recovery-code') },
    });

    const result = await flows.recover('AAAA-BBBB-CCCC-DDDD');

    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'api', code: 'invalid-recovery-code' },
    });
  });
});

describe('registerRecoveryPasskey', () => {
  const replies = {
    '/api/auth/recovery/passkey/options': { status: 200, body: registrationOptions },
    '/api/auth/recovery/passkey/verify': { status: 204 },
  };

  it('registers the passkey with its nickname', async () => {
    const { flows, sent, createPasskey } = setup({ replies });

    const result = await flows.registerRecoveryPasskey('Laptop');

    expect(result).toEqual({ ok: true, data: undefined });
    expect(createPasskey).toHaveBeenCalledWith(registrationOptions);
    expect(sent).toEqual([
      { url: '/api/auth/recovery/passkey/options', body: {} },
      {
        url: '/api/auth/recovery/passkey/verify',
        body: { nickname: 'Laptop', response: attestation },
      },
    ]);
  });

  it('returns an expired recovery session', async () => {
    const { flows } = setup({
      replies: { ...replies, '/api/auth/recovery/passkey/verify': apiError(401, 'unauthorized') },
    });

    const result = await flows.registerRecoveryPasskey('Laptop');

    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'api', status: 401, code: 'unauthorized' },
    });
  });

  it('returns a failed prompt without calling verify', async () => {
    const { flows, sent } = setup({
      replies,
      ceremonies: { createPasskey: () => Promise.resolve({ ok: false, error: cancelled }) },
    });

    const result = await flows.registerRecoveryPasskey('Laptop');

    expect(result).toEqual({ ok: false, error: cancelled });
    expect(sent.map(({ url }) => url)).toEqual(['/api/auth/recovery/passkey/options']);
  });
});

describe('stepUp', () => {
  const elevatedUntil = '2026-12-01T12:10:00.000Z';
  const replies = {
    '/api/auth/step-up/options': { status: 200, body: authenticationOptions },
    '/api/auth/step-up/verify': { status: 200, body: { elevatedUntil } },
  };

  it('asks for options, runs the passkey prompt and answers the end of the window', async () => {
    const { flows, sent, getPasskey } = setup({ replies });

    const result = await flows.stepUp();

    expect(result).toEqual({ ok: true, data: { elevatedUntil } });
    expect(getPasskey).toHaveBeenCalledWith(authenticationOptions);
    expect(sent).toEqual([
      { url: '/api/auth/step-up/options', body: {} },
      { url: '/api/auth/step-up/verify', body: { response: assertion } },
    ]);
  });

  it('stops before the prompt when the session is gone', async () => {
    const { flows, getPasskey } = setup({
      replies: { ...replies, '/api/auth/step-up/options': apiError(401, 'unauthorized') },
    });

    const result = await flows.stepUp();

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'unauthorized' } });
    expect(getPasskey).not.toHaveBeenCalled();
  });

  it('returns a failed prompt without calling verify', async () => {
    const { flows, sent } = setup({
      replies,
      ceremonies: { getPasskey: () => Promise.resolve({ ok: false, error: cancelled }) },
    });

    const result = await flows.stepUp();

    expect(result).toEqual({ ok: false, error: cancelled });
    expect(sent.map(({ url }) => url)).toEqual(['/api/auth/step-up/options']);
  });

  it('returns the error of a rejected assertion', async () => {
    const { flows } = setup({
      replies: { ...replies, '/api/auth/step-up/verify': apiError(400, 'challenge-expired') },
    });

    const result = await flows.stepUp();

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'challenge-expired' } });
  });
});

const passkeyId = passkeyIdSchema.parse('0b9e7c1e-3f5a-4d8e-9c2b-1a2b3c4d5e6f');

const passkey: Passkey = {
  id: passkeyId,
  nickname: 'Laptop',
  deviceType: 'singleDevice',
  backedUp: false,
  createdAt: '2026-11-30T10:00:00.000Z',
  lastUsedAt: null,
};

describe('passkey management', () => {
  const passkeyUrl = `/api/auth/passkeys/${passkeyId}`;

  it('lists the passkeys', async () => {
    const { passkeys, methods } = setup({
      replies: { '/api/auth/passkeys': { status: 200, body: { passkeys: [passkey] } } },
    });

    const result = await passkeys.list();

    expect(result).toEqual({ ok: true, data: { passkeys: [passkey] } });
    expect(methods).toEqual(['GET']);
  });

  describe('add', () => {
    const replies = {
      '/api/auth/passkeys/options': { status: 200, body: registrationOptions },
      '/api/auth/passkeys/verify': { status: 201, body: passkey },
    };

    it('asks for options, runs the passkey prompt and sends the nickname with the attestation', async () => {
      const { passkeys, sent, createPasskey } = setup({ replies });

      const result = await passkeys.add('Laptop');

      expect(result).toEqual({ ok: true, data: passkey });
      expect(createPasskey).toHaveBeenCalledWith(registrationOptions);
      expect(sent).toEqual([
        { url: '/api/auth/passkeys/options', body: {} },
        { url: '/api/auth/passkeys/verify', body: { nickname: 'Laptop', response: attestation } },
      ]);
    });

    it('stops before the prompt when a step-up is required', async () => {
      const { passkeys, sent, createPasskey } = setup({
        replies: {
          ...replies,
          '/api/auth/passkeys/options': apiError(403, 'step-up-required'),
        },
      });

      const result = await passkeys.add('Laptop');

      expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'step-up-required' } });
      expect(createPasskey).not.toHaveBeenCalled();
      expect(sent).toHaveLength(1);
    });

    it('returns a failed prompt without calling verify', async () => {
      const { passkeys, sent } = setup({
        replies,
        ceremonies: { createPasskey: () => Promise.resolve({ ok: false, error: cancelled }) },
      });

      const result = await passkeys.add('Laptop');

      expect(result).toEqual({ ok: false, error: cancelled });
      expect(sent.map(({ url }) => url)).toEqual(['/api/auth/passkeys/options']);
    });

    it('returns the error of a rejected attestation', async () => {
      const { passkeys } = setup({
        replies: {
          ...replies,
          '/api/auth/passkeys/verify': apiError(409, 'passkey-already-registered'),
        },
      });

      const result = await passkeys.add('Laptop');

      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'api', code: 'passkey-already-registered' },
      });
    });
  });

  it('renames a passkey', async () => {
    const renamed = { ...passkey, nickname: 'Work laptop' };
    const { passkeys, sent, methods } = setup({
      replies: { [passkeyUrl]: { status: 200, body: renamed } },
    });

    const result = await passkeys.rename({ id: passkeyId, nickname: 'Work laptop' });

    expect(result).toEqual({ ok: true, data: renamed });
    expect(sent).toEqual([{ url: passkeyUrl, body: { nickname: 'Work laptop' } }]);
    expect(methods).toEqual(['PATCH']);
  });

  it('removes a passkey', async () => {
    const { passkeys, sent, methods } = setup({ replies: { [passkeyUrl]: { status: 204 } } });

    const result = await passkeys.remove(passkeyId);

    expect(result).toEqual({ ok: true, data: undefined });
    expect(sent.map(({ url }) => url)).toEqual([passkeyUrl]);
    expect(methods).toEqual(['DELETE']);
  });

  it('returns the refusal to remove the last passkey', async () => {
    const { passkeys } = setup({ replies: { [passkeyUrl]: apiError(409, 'last-passkey') } });

    const result = await passkeys.remove(passkeyId);

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'last-passkey' } });
  });
});

describe('recovery code management', () => {
  const codesUrl = '/api/auth/recovery-codes';

  it('reads how many codes are left', async () => {
    const { codes, methods } = setup({
      replies: { [codesUrl]: { status: 200, body: { remaining: 8 } } },
    });

    const result = await codes.status();

    expect(result).toEqual({ ok: true, data: { remaining: 8 } });
    expect(methods).toEqual(['GET']);
  });

  it('generates a new batch', async () => {
    const { codes, sent, methods } = setup({
      replies: { [codesUrl]: { status: 200, body: { recoveryCodes } } },
    });

    const result = await codes.regenerate();

    expect(result).toEqual({ ok: true, data: { recoveryCodes } });
    expect(sent.map(({ url }) => url)).toEqual([codesUrl]);
    expect(methods).toEqual(['POST']);
  });

  it('returns the request for a step-up', async () => {
    const { codes } = setup({ replies: { [codesUrl]: apiError(403, 'step-up-required') } });

    const result = await codes.regenerate();

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'step-up-required' } });
  });
});

describe('security log', () => {
  it('lists the recent events', async () => {
    const event: AuthEvent = {
      id: authEventIdSchema.parse('3f5a7c1e-0b9e-4d8e-9c2b-1a2b3c4d5e6f'),
      kind: 'login_succeeded',
      createdAt: '2026-12-02T08:15:00.000Z',
      ip: '192.0.2.1',
      userAgent: 'Firefox',
      passkeyNickname: 'Laptop',
    };
    const { events, methods } = setup({
      replies: { '/api/auth/events': { status: 200, body: { events: [event] } } },
    });

    const result = await events.list();

    expect(result).toEqual({ ok: true, data: { events: [event] } });
    expect(methods).toEqual(['GET']);
  });
});

describe('session management', () => {
  const session: Session = {
    id: sessionIdSchema.parse('7c1e0b9e-3f5a-4d8e-9c2b-1a2b3c4d5e6f'),
    scope: 'full',
    clientKind: 'web',
    createdAt: '2026-11-30T10:00:00.000Z',
    lastSeenAt: '2026-12-02T08:15:00.000Z',
    expiresAt: '2027-01-01T08:15:00.000Z',
    userAgent: 'Firefox',
    ip: '192.0.2.1',
    current: false,
  };
  const sessionUrl = `/api/auth/sessions/${session.id}`;

  it('lists the sessions', async () => {
    const { sessions, methods } = setup({
      replies: { '/api/auth/sessions': { status: 200, body: { sessions: [session] } } },
    });

    const result = await sessions.list();

    expect(result).toEqual({ ok: true, data: { sessions: [session] } });
    expect(methods).toEqual(['GET']);
  });

  it('revokes a session', async () => {
    const { sessions, sent, methods } = setup({ replies: { [sessionUrl]: { status: 204 } } });

    const result = await sessions.revoke(session.id);

    expect(result).toEqual({ ok: true, data: undefined });
    expect(sent.map(({ url }) => url)).toEqual([sessionUrl]);
    expect(methods).toEqual(['DELETE']);
  });

  it('returns the request for a step-up', async () => {
    const { sessions } = setup({ replies: { [sessionUrl]: apiError(403, 'step-up-required') } });

    const result = await sessions.revoke(session.id);

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'step-up-required' } });
  });
});

describe.each([
  { action: 'here', url: '/api/auth/logout' },
  { action: 'everywhere', url: '/api/auth/logout/everywhere' },
] as const)('sign out $action', ({ action, url }) => {
  it('ends the access', async () => {
    const { signOut, sent, methods } = setup({ replies: { [url]: { status: 204 } } });

    const result = await signOut[action]();

    expect(result).toEqual({ ok: true, data: undefined });
    expect(sent).toEqual([{ url, body: {} }]);
    expect(methods).toEqual(['POST']);
  });

  it('returns the error of a session that is already gone', async () => {
    const { signOut } = setup({ replies: { [url]: apiError(401, 'unauthorized') } });

    const result = await signOut[action]();

    expect(result).toMatchObject({ ok: false, error: { kind: 'api', code: 'unauthorized' } });
  });
});
