import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { session } from '../../db/schema/index.ts';
import { createSessionRepository } from './session.repository.ts';
import {
  createSessionService,
  fullSessionLifetimeMs,
  hashSessionToken,
  sessionRenewalIntervalMs,
} from './session.service.ts';

const database = await createTestDatabase();
const repository = createSessionRepository(database.db);

afterAll(async () => {
  await database.drop();
});

const createdAt = new Date('2026-03-01T12:00:00Z');
const later = (ms: number) => new Date(createdAt.getTime() + ms);

const insertRow = (tokenHash: Buffer) =>
  repository.insert({
    tokenHash,
    scope: 'full',
    createdAt,
    lastSeenAt: createdAt,
    expiresAt: later(fullSessionLifetimeMs),
    userAgent: 'Firefox',
    ip: '192.0.2.1',
  });

describe('session repository', () => {
  it('finds a session by token hash until it expires', async () => {
    const tokenHash = randomBytes(32);
    const inserted = await insertRow(tokenHash);

    expect(await repository.findActiveByTokenHash({ tokenHash, now: createdAt })).toEqual(inserted);
    expect(
      await repository.findActiveByTokenHash({ tokenHash, now: later(fullSessionLifetimeMs - 1) }),
    ).toEqual(inserted);
    expect(
      await repository.findActiveByTokenHash({ tokenHash, now: later(fullSessionLifetimeMs) }),
    ).toBeUndefined();
  });

  it('does not find an unknown hash', async () => {
    await insertRow(randomBytes(32));
    expect(
      await repository.findActiveByTokenHash({ tokenHash: randomBytes(32), now: createdAt }),
    ).toBeUndefined();
  });

  it('extends a session', async () => {
    const tokenHash = randomBytes(32);
    const { id } = await insertRow(tokenHash);
    const lastSeenAt = later(sessionRenewalIntervalMs);
    const expiresAt = later(sessionRenewalIntervalMs + fullSessionLifetimeMs);

    await repository.extend({ id, lastSeenAt, expiresAt });

    const [row] = await database.db.select().from(session).where(eq(session.id, id));
    expect(row).toMatchObject({ lastSeenAt, expiresAt, createdAt });
  });

  it('sets the end of the step-up window of one session', async () => {
    const { id } = await insertRow(randomBytes(32));
    const { id: otherId } = await insertRow(randomBytes(32));
    const elevatedUntil = later(10 * 60_000);

    await repository.elevate({ id, elevatedUntil });

    const [row] = await database.db.select().from(session).where(eq(session.id, id));
    const [other] = await database.db.select().from(session).where(eq(session.id, otherId));
    expect(row?.elevatedUntil).toEqual(elevatedUntil);
    expect(other?.elevatedUntil).toBeNull();
  });

  it('lists the sessions that have not expired, most recently seen first', async () => {
    await database.db.delete(session);
    const older = await insertRow(randomBytes(32));
    const recent = await insertRow(randomBytes(32));
    await repository.extend({
      id: recent.id,
      lastSeenAt: later(sessionRenewalIntervalMs),
      expiresAt: later(sessionRenewalIntervalMs + fullSessionLifetimeMs),
    });

    const listed = await repository.listActive(later(sessionRenewalIntervalMs));
    expect(listed.map((row) => row.id)).toEqual([recent.id, older.id]);
    const afterExpiry = await repository.listActive(later(fullSessionLifetimeMs));
    expect(afterExpiry.map((row) => row.id)).toEqual([recent.id]);
  });

  it('deletes sessions by token hash, by id and all at once', async () => {
    await database.db.delete(session);
    const byHash = randomBytes(32);
    await insertRow(byHash);
    const { id } = await insertRow(randomBytes(32));
    await insertRow(randomBytes(32));
    await insertRow(randomBytes(32));

    await repository.deleteByTokenHash(byHash);
    expect(await repository.deleteById(id)).toBe(true);
    expect(await repository.deleteById(id)).toBe(false);
    expect(await database.db.select().from(session)).toHaveLength(2);
    expect(await repository.deleteAll()).toBe(2);
    expect(await database.db.select().from(session)).toEqual([]);
  });
});

describe('session service on PostgreSQL', () => {
  it('stores the token hash, never the token, and authenticates with it', async () => {
    const service = createSessionService({ repository, clock: () => createdAt });
    const { token, session: created } = await service.create({
      scope: 'full',
      clientKind: 'web',
      userAgent: 'Safari',
      ip: '2001:db8::1',
    });

    const [row] = await database.db.select().from(session).where(eq(session.id, created.id));
    expect(row?.tokenHash.equals(hashSessionToken(token))).toBe(true);
    expect(row?.ip).toBe('2001:db8::1');
    expect(await service.authenticate(token)).toEqual({ session: created, renewed: false });
  });

  it('creates a recovery session that satisfies the 15-minute lifetime CHECK', async () => {
    const service = createSessionService({ repository, clock: () => createdAt });
    const { session: created } = await service.create({
      scope: 'recovery',
      clientKind: 'web',
      userAgent: 'Safari',
      ip: '192.0.2.1',
    });
    expect(created.scope).toBe('recovery');
  });
});
