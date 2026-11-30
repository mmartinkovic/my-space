import { describe, expect, it } from 'vitest';
import { createInMemorySessionRepository } from '../../../test/sessions.ts';
import {
  createSessionService,
  fullSessionLifetimeMs,
  hashSessionToken,
  recoverySessionLifetimeMs,
  sessionRenewalIntervalMs,
  stepUpLifetimeMs,
} from './session.service.ts';

const start = new Date('2026-03-01T12:00:00Z');

const setup = () => {
  let now = start;
  const repository = createInMemorySessionRepository();
  const service = createSessionService({ repository, clock: () => now });
  return {
    repository,
    service,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
};

const createFull = (service: ReturnType<typeof setup>['service']) =>
  service.create({ scope: 'full', clientKind: 'web', userAgent: 'Firefox', ip: '192.0.2.1' });

describe('createSessionService.create', () => {
  it('returns a 32-byte base64url token and stores only its SHA-256 hash', async () => {
    const { service, repository } = setup();
    const { token, session } = await createFull(service);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(session.tokenHash.equals(hashSessionToken(token))).toBe(true);
    expect(JSON.stringify([...repository.rows.values()])).not.toContain(token);
  });

  it('issues a different token every time', async () => {
    const { service } = setup();
    const first = await createFull(service);
    const second = await createFull(service);
    expect(first.token).not.toBe(second.token);
  });

  it.each([
    ['full', fullSessionLifetimeMs],
    ['recovery', recoverySessionLifetimeMs],
  ] as const)('gives a %s session its lifetime from one clock reading', async (scope, lifetime) => {
    const { service } = setup();
    const { session } = await service.create({
      scope,
      clientKind: 'web',
      userAgent: 'Safari',
      ip: '192.0.2.1',
    });
    expect(session.createdAt).toEqual(start);
    expect(session.lastSeenAt).toEqual(start);
    expect(session.expiresAt.getTime() - session.createdAt.getTime()).toBe(lifetime);
  });

  it('truncates the user agent to 300 characters', async () => {
    const { service } = setup();
    const { session } = await service.create({
      scope: 'full',
      clientKind: 'web',
      userAgent: 'x'.repeat(500),
      ip: '192.0.2.1',
    });
    expect(session.userAgent).toHaveLength(300);
  });
});

describe('createSessionService.authenticate', () => {
  it('resolves a valid token to its session', async () => {
    const { service } = setup();
    const { token, session } = await createFull(service);
    expect(await service.authenticate(token)).toEqual({ session, renewed: false });
  });

  it.each([
    ['an unknown token', 'A'.repeat(43)],
    ['a too short token', 'abc'],
    ['a token with invalid characters', `${'A'.repeat(42)}=`],
    ['an empty token', ''],
  ])('rejects %s', async (_case, token) => {
    const { service } = setup();
    await createFull(service);
    expect(await service.authenticate(token)).toBeUndefined();
  });

  it('rejects a full session once it has expired', async () => {
    const { service, advance } = setup();
    const { token } = await createFull(service);
    advance(fullSessionLifetimeMs);
    expect(await service.authenticate(token)).toBeUndefined();
  });

  it('does not write while the session was seen within the renewal interval', async () => {
    const { service, advance } = setup();
    const { token, session } = await createFull(service);
    advance(sessionRenewalIntervalMs - 1);
    expect(await service.authenticate(token)).toEqual({ session, renewed: false });
  });

  it('slides the expiry of a full session forward once the renewal interval has passed', async () => {
    const { service, repository, advance } = setup();
    const { token, session } = await createFull(service);
    advance(fullSessionLifetimeMs - 1);

    const result = await service.authenticate(token);
    const now = new Date(start.getTime() + fullSessionLifetimeMs - 1);
    expect(result?.renewed).toBe(true);
    expect(result?.session.lastSeenAt).toEqual(now);
    expect(result?.session.expiresAt).toEqual(new Date(now.getTime() + fullSessionLifetimeMs));
    expect(repository.rows.get(session.id)?.expiresAt).toEqual(result?.session.expiresAt);

    advance(fullSessionLifetimeMs - 1);
    expect(await service.authenticate(token)).toMatchObject({ renewed: true });
  });

  it('never extends a recovery session', async () => {
    const { service, advance } = setup();
    const { token, session } = await service.create({
      scope: 'recovery',
      clientKind: 'web',
      userAgent: 'Safari',
      ip: '192.0.2.1',
    });
    advance(recoverySessionLifetimeMs - 1);
    expect(await service.authenticate(token)).toEqual({ session, renewed: false });
    advance(1);
    expect(await service.authenticate(token)).toBeUndefined();
  });
});

describe('createSessionService.elevate', () => {
  it('opens the step-up window of one session for 10 minutes from now', async () => {
    const { service, repository, advance } = setup();
    const elevated = await createFull(service);
    const other = await createFull(service);
    advance(5000);

    const elevatedUntil = await service.elevate(elevated.session.id);

    expect(elevatedUntil).toEqual(new Date(start.getTime() + 5000 + stepUpLifetimeMs));
    expect(stepUpLifetimeMs).toBe(10 * 60_000);
    expect(repository.rows.get(elevated.session.id)?.elevatedUntil).toEqual(elevatedUntil);
    expect(repository.rows.get(other.session.id)?.elevatedUntil).toBeNull();
  });
});

describe('createSessionService.revoke*', () => {
  it('revokes the session of a token and ignores unknown or malformed tokens', async () => {
    const { service, repository } = setup();
    const kept = await createFull(service);
    const revoked = await createFull(service);

    await service.revokeByToken('not a token');
    await service.revokeByToken('A'.repeat(43));
    expect(repository.rows.size).toBe(2);

    await service.revokeByToken(revoked.token);
    expect(await service.authenticate(revoked.token)).toBeUndefined();
    expect(await service.authenticate(kept.token)).toMatchObject({ session: kept.session });
  });

  it('revokes one session by id or all of them', async () => {
    const { service } = setup();
    const first = await createFull(service);
    const second = await createFull(service);
    const third = await createFull(service);

    expect(await service.revoke(first.session.id)).toBe(true);
    expect(await service.revoke(first.session.id)).toBe(false);
    expect(await service.authenticate(first.token)).toBeUndefined();
    expect(await service.revokeAll()).toBe(2);
    expect(await service.authenticate(second.token)).toBeUndefined();
    expect(await service.authenticate(third.token)).toBeUndefined();
  });
});

describe('createSessionService.listActive', () => {
  it('lists the sessions that have not expired, most recently seen first', async () => {
    const { service, advance } = setup();
    const expiring = await service.create({
      scope: 'recovery',
      clientKind: 'web',
      userAgent: 'Safari',
      ip: '192.0.2.2',
    });
    advance(1);
    const older = await createFull(service);
    advance(1);
    const newer = await createFull(service);

    expect((await service.listActive()).map((row) => row.id)).toEqual([
      newer.session.id,
      older.session.id,
      expiring.session.id,
    ]);
    advance(recoverySessionLifetimeMs);
    expect((await service.listActive()).map((row) => row.id)).toEqual([
      newer.session.id,
      older.session.id,
    ]);
  });
});
