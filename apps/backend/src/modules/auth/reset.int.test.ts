import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import {
  appSettings,
  authEvent,
  recoveryCode,
  session,
  webauthnChallenge,
  webauthnCredential,
} from '../../db/schema/index.ts';
import { hashSetupToken, resetAuth } from './reset.ts';

const database = await createTestDatabase();
const { db, pool } = database;

afterAll(async () => {
  await database.drop();
});

const now = new Date('2026-03-01T12:00:00Z');
const userHandle = randomBytes(32);

const seedAuthData = async () => {
  await db.insert(webauthnCredential).values(
    ['Laptop', 'Phone'].map((nickname) => ({
      credentialId: randomBytes(16),
      publicKey: randomBytes(65),
      signCount: 0,
      transports: ['internal'],
      deviceType: 'multiDevice' as const,
      backedUp: true,
      nickname,
    })),
  );
  await db.insert(recoveryCode).values(
    Array.from({ length: 3 }, () => ({
      batchId: '0192f0c0-0000-7000-8000-000000000001',
      codeHash: randomBytes(32),
    })),
  );
  const sessions = await db
    .insert(session)
    .values(
      (['full', 'recovery'] as const).map((scope) => ({
        tokenHash: randomBytes(32),
        scope,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        userAgent: 'test',
        ip: '127.0.0.1',
      })),
    )
    .returning({ id: session.id });
  await db.insert(webauthnChallenge).values([
    { kind: 'authentication', challenge: randomBytes(32), sessionId: null, expiresAt: now },
    {
      kind: 'registration',
      challenge: randomBytes(32),
      sessionId: sessions[0]?.id ?? null,
      expiresAt: now,
    },
  ]);
};

const settingsRow = async () => {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.id, 1));
  if (row === undefined) {
    throw new Error('app_settings row missing');
  }
  return row;
};

const counts = async () => ({
  passkeys: (await db.select().from(webauthnCredential)).length,
  recoveryCodes: (await db.select().from(recoveryCode)).length,
  sessions: (await db.select().from(session)).length,
  challenges: (await db.select().from(webauthnChallenge)).length,
});

beforeEach(async () => {
  await db.delete(webauthnChallenge);
  await db.delete(session);
  await db.delete(webauthnCredential);
  await db.delete(recoveryCode);
  await db.delete(authEvent);
  await db
    .update(appSettings)
    .set({ webauthnUserHandle: userHandle, setupTokenHash: null, setupTokenExpiresAt: null });
  await seedAuthData();
});

describe('resetAuth', () => {
  it('deletes every passkey, recovery code, session and challenge', async () => {
    const outcome = await resetAuth({ db, now });

    expect(outcome.removed).toEqual({ passkeys: 2, recoveryCodes: 3, sessions: 2, challenges: 2 });
    expect(await counts()).toEqual({ passkeys: 0, recoveryCodes: 0, sessions: 0, challenges: 0 });
  });

  it('stores only the hash of a fresh token that expires in 15 minutes', async () => {
    const { setupToken, expiresAt } = await resetAuth({ db, now });

    expect(setupToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt).toEqual(new Date('2026-03-01T12:15:00Z'));
    const settings = await settingsRow();
    expect(settings.setupTokenHash).toEqual(hashSetupToken(setupToken));
    expect(settings.setupTokenExpiresAt).toEqual(expiresAt);
    expect(settings.updatedAt).toEqual(now);
    expect(settings.webauthnUserHandle).toEqual(userHandle);
    expect(JSON.stringify(settings)).not.toContain(setupToken);
  });

  it('writes an auth_reset audit entry without client data or the token', async () => {
    const { setupToken } = await resetAuth({ db, now });

    const events = await db.select().from(authEvent);
    expect(events).toEqual([
      expect.objectContaining({
        kind: 'auth_reset',
        ip: null,
        userAgent: null,
        detail: 'removed 2 passkeys, 3 recovery codes, 2 sessions',
      }),
    ]);
    expect(JSON.stringify(events)).not.toContain(setupToken);
  });

  it('replaces the token of an earlier reset', async () => {
    const first = await resetAuth({ db, now });
    const later = new Date('2026-03-01T12:10:00Z');
    const second = await resetAuth({ db, now: later });

    expect(second.setupToken).not.toBe(first.setupToken);
    expect(second.removed).toEqual({ passkeys: 0, recoveryCodes: 0, sessions: 0, challenges: 0 });
    const settings = await settingsRow();
    expect(settings.setupTokenHash).toEqual(hashSetupToken(second.setupToken));
    expect(settings.setupTokenExpiresAt).toEqual(new Date('2026-03-01T12:25:00Z'));
    expect(await db.select().from(authEvent)).toHaveLength(2);
  });

  it('changes nothing when a step of the reset fails', async () => {
    await pool.query(`
      CREATE FUNCTION fail_auth_event() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'audit unavailable'; END $$;
      CREATE TRIGGER fail_auth_event BEFORE INSERT ON auth_event
        FOR EACH ROW EXECUTE FUNCTION fail_auth_event();
    `);
    try {
      await expect(resetAuth({ db, now })).rejects.toThrow();
    } finally {
      await pool.query(`
        DROP TRIGGER fail_auth_event ON auth_event;
        DROP FUNCTION fail_auth_event();
      `);
    }

    expect(await counts()).toEqual({ passkeys: 2, recoveryCodes: 3, sessions: 2, challenges: 2 });
    const settings = await settingsRow();
    expect(settings.setupTokenHash).toBeNull();
    expect(settings.setupTokenExpiresAt).toBeNull();
  });

  it('refuses to run without the settings row and deletes nothing', async () => {
    await db.delete(appSettings);
    try {
      await expect(resetAuth({ db, now })).rejects.toThrow('app_settings row missing');
      expect(await counts()).toEqual({ passkeys: 2, recoveryCodes: 3, sessions: 2, challenges: 2 });
    } finally {
      await db.insert(appSettings).values({ id: 1 });
    }
  });
});
