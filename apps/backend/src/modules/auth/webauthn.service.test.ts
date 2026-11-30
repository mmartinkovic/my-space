import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createTestAuthenticator } from '../../../test/webauthn-authenticator.ts';
import { AppError } from '../../errors.ts';
import { challengeLifetimeMs, type ChallengeRepository } from './challenge.repository.ts';
import type { CredentialRepository, CredentialRow } from './credential.repository.ts';
import { createWebAuthnService, generateUserHandle } from './webauthn.service.ts';

const appOrigin = 'https://dash.example.test';
const rpId = 'example.test';
const now = new Date('2026-03-01T12:00:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);

type StoredChallenge = {
  readonly kind: 'registration' | 'authentication';
  readonly challenge: Buffer;
  readonly sessionId: string | null;
  readonly expiresAt: Date;
};

/** Same contract as the PostgreSQL repository (covered by its integration test). */
const createInMemoryChallenges = (): ChallengeRepository => {
  let stored: StoredChallenge[] = [];
  return {
    issue: ({ kind, sessionId, now: issuedAt }) => {
      const challenge = randomBytes(32);
      stored.push({
        kind,
        challenge,
        sessionId,
        expiresAt: new Date(issuedAt.getTime() + challengeLifetimeMs),
      });
      return Promise.resolve(challenge);
    },
    consume: ({ kind, challenge, now: attemptedAt }) => {
      const match = stored.find((row) => row.kind === kind && row.challenge.equals(challenge));
      stored = stored.filter((row) => row !== match);
      return Promise.resolve(
        match === undefined || match.expiresAt.getTime() <= attemptedAt.getTime()
          ? undefined
          : { sessionId: match.sessionId },
      );
    },
  };
};

/** Same contract as the PostgreSQL repository (covered by its integration test). */
const createInMemoryCredentials = () => {
  let rows: CredentialRow[] = [];
  const repository: Pick<CredentialRepository, 'findByCredentialId' | 'recordUse'> = {
    findByCredentialId: (credentialId) =>
      Promise.resolve(rows.find((row) => row.credentialId.equals(credentialId))),
    recordUse: ({ id, signCount, backedUp, now: usedAt }) => {
      const row = rows.find((candidate) => candidate.id === id);
      const advances =
        row !== undefined && (signCount === 0 ? row.signCount === 0 : row.signCount < signCount);
      if (!advances) {
        return Promise.resolve(false);
      }
      rows = rows.map((candidate) =>
        candidate.id === id ? { ...candidate, signCount, backedUp, lastUsedAt: usedAt } : candidate,
      );
      return Promise.resolve(true);
    },
  };
  return {
    repository,
    add: (row: CredentialRow) => {
      rows = [...rows, row];
    },
    rows: () => rows,
  };
};

const setUp = () => {
  const credentials = createInMemoryCredentials();
  const service = createWebAuthnService({
    appOrigin,
    rpId,
    rpName: 'Dashboard',
    challenges: createInMemoryChallenges(),
    credentials: credentials.repository,
  });
  const authenticator = createTestAuthenticator();
  const options = (sessionId: string | null = null) =>
    service.registrationOptions({
      userHandle: generateUserHandle(),
      excludeCredentialIds: [],
      sessionId,
      now,
    });
  return { service, authenticator, options, credentials };
};

const credentialRowId = '0190a5f4-0000-7000-8000-0000000000aa';

/** Registers the authenticator and stores its row with the given sign counter. */
const setUpRegistered = async ({ signCount = 0 }: { readonly signCount?: number } = {}) => {
  const context = setUp();
  const response = context.authenticator.register({
    options: await context.options(),
    origin: appOrigin,
  });
  const { credential } = await context.service.verifyRegistration({
    response,
    nickname: 'Laptop',
    now,
  });
  context.credentials.add({
    ...credential,
    id: credentialRowId,
    signCount,
    createdAt: now,
    lastUsedAt: null,
  });
  const loginOptions = (sessionId: string | null = null) =>
    context.service.authenticationOptions({ sessionId, now });
  return { ...context, loginOptions };
};

const rejection = async (promise: Promise<unknown>) => {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof AppError)) {
    throw new Error('expected an AppError rejection', { cause: error });
  }
  return error.detail;
};

describe('registration options', () => {
  it('require a discoverable, user-verified passkey without attestation', async () => {
    const { options } = setUp();

    const result = await options();

    expect(result.rp).toEqual({ id: rpId, name: 'Dashboard' });
    expect(result.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    });
    expect(result.attestation).toBe('none');
    expect(result.pubKeyCredParams.map((param) => param.alg)).toEqual([-7, -257]);
    expect(result.timeout).toBe(challengeLifetimeMs);
  });

  it('carry the user handle and exclude registered credentials', async () => {
    const { service } = setUp();
    const userHandle = generateUserHandle();
    const registered = randomBytes(16);

    const result = await service.registrationOptions({
      userHandle,
      excludeCredentialIds: [registered],
      sessionId: null,
      now,
    });

    expect(result.user.id).toBe(userHandle.toString('base64url'));
    expect(result.excludeCredentials?.map((credential) => credential.id)).toEqual([
      registered.toString('base64url'),
    ]);
  });
});

describe('registration verification', () => {
  it('accepts the authenticator response and maps it to a credential row', async () => {
    const { service, authenticator, options } = setUp();
    const response = authenticator.register({ options: await options(), origin: appOrigin });

    const result = await service.verifyRegistration({
      response,
      nickname: 'Laptop',
      now: later(1000),
    });

    expect(result).toEqual({
      sessionId: null,
      credential: {
        credentialId: authenticator.credentialId,
        publicKey: authenticator.cosePublicKey,
        signCount: 0,
        transports: ['internal'],
        deviceType: 'singleDevice',
        backedUp: false,
        nickname: 'Laptop',
        createdAt: later(1000),
      },
    });
  });

  it('maps a synced passkey as a backed-up multi-device credential', async () => {
    const { service, authenticator, options } = setUp();
    const response = authenticator.register({
      options: await options(),
      origin: appOrigin,
      backedUp: true,
      transports: ['hybrid', 'internal'],
    });

    const { credential } = await service.verifyRegistration({ response, nickname: 'iPhone', now });

    expect(credential).toMatchObject({
      deviceType: 'multiDevice',
      backedUp: true,
      transports: ['hybrid', 'internal'],
    });
  });

  it('returns the session the ceremony was started in', async () => {
    const { service, authenticator, options } = setUp();
    const sessionId = '0190a5f4-0000-7000-8000-000000000001';
    const response = authenticator.register({
      options: await options(sessionId),
      origin: appOrigin,
    });

    const result = await service.verifyRegistration({ response, nickname: 'Key', now });

    expect(result.sessionId).toBe(sessionId);
  });

  it.each([
    ['a foreign origin', { origin: 'https://evil.example' }],
    ['the origin over plain http', { origin: 'http://dash.example.test' }],
    ['a different RP ID', { rpId: 'evil.example' }],
    ['no user verification', { userVerified: false }],
  ])('rejects a response with %s', async (_case, change) => {
    const { service, authenticator, options } = setUp();
    const response = authenticator.register({
      options: await options(),
      origin: appOrigin,
      ...change,
    });

    const detail = await rejection(service.verifyRegistration({ response, nickname: 'Key', now }));

    expect(detail).toMatchObject({ kind: 'bad-request', code: 'passkey-verification-failed' });
  });

  it('rejects a challenge that was never issued', async () => {
    const { service, authenticator, options } = setUp();
    const response = authenticator.register({
      options: await options(),
      origin: appOrigin,
      challenge: randomBytes(32).toString('base64url'),
    });

    const detail = await rejection(service.verifyRegistration({ response, nickname: 'Key', now }));

    expect(detail).toMatchObject({ kind: 'bad-request', code: 'challenge-expired' });
  });

  it('rejects a challenge that was already used', async () => {
    const { service, authenticator, options } = setUp();
    const response = authenticator.register({ options: await options(), origin: appOrigin });
    await service.verifyRegistration({ response, nickname: 'Key', now });

    const detail = await rejection(service.verifyRegistration({ response, nickname: 'Key', now }));

    expect(detail).toMatchObject({ code: 'challenge-expired' });
  });

  it('rejects an expired challenge', async () => {
    const { service, authenticator, options } = setUp();
    const response = authenticator.register({ options: await options(), origin: appOrigin });

    const detail = await rejection(
      service.verifyRegistration({ response, nickname: 'Key', now: later(challengeLifetimeMs) }),
    );

    expect(detail).toMatchObject({ code: 'challenge-expired' });
  });

  it('consumes the challenge even when the response is rejected', async () => {
    const { service, authenticator, options } = setUp();
    const registrationOptions = await options();
    const foreign = authenticator.register({
      options: registrationOptions,
      origin: 'https://evil.example',
    });
    await rejection(service.verifyRegistration({ response: foreign, nickname: 'Key', now }));
    const genuine = authenticator.register({ options: registrationOptions, origin: appOrigin });

    const detail = await rejection(
      service.verifyRegistration({ response: genuine, nickname: 'Key', now }),
    );

    expect(detail).toMatchObject({ code: 'challenge-expired' });
  });

  it('rejects client data that is not JSON with a challenge', async () => {
    const { service, authenticator, options } = setUp();
    const response = authenticator.register({ options: await options(), origin: appOrigin });

    const detail = await rejection(
      service.verifyRegistration({
        response: {
          ...response,
          response: {
            ...response.response,
            clientDataJSON: Buffer.from('nope').toString('base64url'),
          },
        },
        nickname: 'Key',
        now,
      }),
    );

    expect(detail).toMatchObject({ code: 'passkey-verification-failed' });
  });
});

describe('authentication options', () => {
  it('ask for a discoverable, user-verified passkey of this RP', async () => {
    const { service } = setUp();

    const result = await service.authenticationOptions({ sessionId: null, now });

    expect(result.rpId).toBe(rpId);
    expect(result.userVerification).toBe('required');
    expect(result.allowCredentials).toBeUndefined();
    expect(result.timeout).toBe(challengeLifetimeMs);
  });
});

describe('authentication verification', () => {
  it('accepts the assertion and records the use of the passkey', async () => {
    const { service, authenticator, loginOptions, credentials } = await setUpRegistered();
    const response = authenticator.authenticate({
      options: await loginOptions(),
      origin: appOrigin,
      backedUp: true,
    });

    const result = await service.verifyAuthentication({ response, now: later(1000) });

    expect(result).toEqual({
      sessionId: null,
      credential: { id: credentialRowId, nickname: 'Laptop' },
    });
    expect(credentials.rows()).toMatchObject([
      { signCount: 0, backedUp: true, lastUsedAt: later(1000) },
    ]);
  });

  it('returns the session the ceremony was started in', async () => {
    const { service, authenticator, loginOptions } = await setUpRegistered();
    const sessionId = '0190a5f4-0000-7000-8000-000000000001';
    const response = authenticator.authenticate({
      options: await loginOptions(sessionId),
      origin: appOrigin,
    });

    const result = await service.verifyAuthentication({ response, now });

    expect(result.sessionId).toBe(sessionId);
  });

  it.each([
    ['a passkey that does not count (0 → 0)', 0, 0],
    ['a growing counter', 5, 6],
    ['a counter that jumps ahead', 5, 1000],
    ['the first count of a passkey', 0, 1],
  ])('accepts %s', async (_case, stored, reported) => {
    const { service, authenticator, loginOptions, credentials } = await setUpRegistered({
      signCount: stored,
    });
    const response = authenticator.authenticate({
      options: await loginOptions(),
      origin: appOrigin,
      signCount: reported,
    });

    await service.verifyAuthentication({ response, now });

    expect(credentials.rows()).toMatchObject([{ signCount: reported }]);
  });

  it.each([
    ['a repeated counter', 5, 5],
    ['a lower counter', 5, 3],
    ['a counter reset to 0', 5, 0],
  ])('rejects %s and keeps the stored counter', async (_case, stored, reported) => {
    const { service, authenticator, loginOptions, credentials } = await setUpRegistered({
      signCount: stored,
    });
    const response = authenticator.authenticate({
      options: await loginOptions(),
      origin: appOrigin,
      signCount: reported,
    });

    const detail = await rejection(service.verifyAuthentication({ response, now }));

    expect(detail).toMatchObject({ kind: 'bad-request', code: 'passkey-verification-failed' });
    expect(credentials.rows()).toMatchObject([{ signCount: stored, lastUsedAt: null }]);
  });

  it('rejects a passkey that is not registered', async () => {
    const { service, loginOptions } = await setUpRegistered();
    const stranger = createTestAuthenticator();
    const response = stranger.authenticate({ options: await loginOptions(), origin: appOrigin });

    const detail = await rejection(service.verifyAuthentication({ response, now }));

    expect(detail).toMatchObject({ kind: 'bad-request', code: 'unknown-passkey' });
  });

  it('rejects a signature made with another key', async () => {
    const { service, authenticator, loginOptions, credentials } = await setUpRegistered();
    const forged = createTestAuthenticator().authenticate({
      options: await loginOptions(),
      origin: appOrigin,
    });
    const genuineId = authenticator.credentialId.toString('base64url');

    const detail = await rejection(
      service.verifyAuthentication({
        response: { ...forged, id: genuineId, rawId: genuineId },
        now,
      }),
    );

    expect(detail).toMatchObject({ code: 'passkey-verification-failed' });
    expect(credentials.rows()).toMatchObject([{ lastUsedAt: null }]);
  });

  it.each([
    ['a foreign origin', { origin: 'https://evil.example' }],
    ['the origin over plain http', { origin: 'http://dash.example.test' }],
    ['a different RP ID', { rpId: 'evil.example' }],
    ['no user verification', { userVerified: false }],
  ])('rejects an assertion with %s', async (_case, change) => {
    const { service, authenticator, loginOptions, credentials } = await setUpRegistered();
    const response = authenticator.authenticate({
      options: await loginOptions(),
      origin: appOrigin,
      ...change,
    });

    const detail = await rejection(service.verifyAuthentication({ response, now }));

    expect(detail).toMatchObject({ kind: 'bad-request', code: 'passkey-verification-failed' });
    expect(credentials.rows()).toMatchObject([{ lastUsedAt: null }]);
  });

  it('rejects a challenge that was issued for a registration', async () => {
    const { service, authenticator, options, loginOptions } = await setUpRegistered();
    const registrationOptions = await options();
    const response = authenticator.authenticate({
      options: await loginOptions(),
      origin: appOrigin,
      challenge: registrationOptions.challenge,
    });

    const detail = await rejection(service.verifyAuthentication({ response, now }));

    expect(detail).toMatchObject({ code: 'challenge-expired' });
  });

  it('rejects a challenge that was already used', async () => {
    const { service, authenticator, loginOptions } = await setUpRegistered();
    const response = authenticator.authenticate({
      options: await loginOptions(),
      origin: appOrigin,
    });
    await service.verifyAuthentication({ response, now });

    const detail = await rejection(service.verifyAuthentication({ response, now }));

    expect(detail).toMatchObject({ code: 'challenge-expired' });
  });

  it('rejects an expired challenge', async () => {
    const { service, authenticator, loginOptions } = await setUpRegistered();
    const response = authenticator.authenticate({
      options: await loginOptions(),
      origin: appOrigin,
    });

    const detail = await rejection(
      service.verifyAuthentication({ response, now: later(challengeLifetimeMs) }),
    );

    expect(detail).toMatchObject({ code: 'challenge-expired' });
  });

  it('consumes the challenge even when the passkey is unknown', async () => {
    const { service, authenticator, loginOptions } = await setUpRegistered();
    const requestOptions = await loginOptions();
    const stranger = createTestAuthenticator().authenticate({
      options: requestOptions,
      origin: appOrigin,
    });
    await rejection(service.verifyAuthentication({ response: stranger, now }));
    const genuine = authenticator.authenticate({ options: requestOptions, origin: appOrigin });

    const detail = await rejection(service.verifyAuthentication({ response: genuine, now }));

    expect(detail).toMatchObject({ code: 'challenge-expired' });
  });
});
