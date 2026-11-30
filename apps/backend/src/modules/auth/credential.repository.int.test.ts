import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { appSettings, webauthnCredential } from '../../db/schema/index.ts';
import { createCredentialRepository } from './credential.repository.ts';
import { generateUserHandle } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;
const repository = createCredentialRepository(db);

afterAll(async () => {
  await database.drop();
});

beforeEach(async () => {
  await db.delete(webauthnCredential);
  await db.update(appSettings).set({ webauthnUserHandle: null });
});

const createdAt = new Date('2026-03-01T12:00:00Z');
const usedAt = new Date('2026-03-02T08:00:00Z');

const newCredential = ({
  nickname = 'Laptop',
  registeredAt = createdAt,
}: { readonly nickname?: string; readonly registeredAt?: Date } = {}) => ({
  credentialId: randomBytes(16),
  publicKey: randomBytes(77),
  signCount: 0,
  transports: ['internal'],
  deviceType: 'singleDevice' as const,
  backedUp: false,
  nickname,
  createdAt: registeredAt,
});

const insertCredential = async (signCount: number, nickname = 'Laptop') => {
  const [row] = await db
    .insert(webauthnCredential)
    .values({ ...newCredential({ nickname }), signCount })
    .returning();
  if (row === undefined) {
    throw new Error('credential insert returned no row');
  }
  return row;
};

const stored = async (id: string) => {
  const rows = await db.select().from(webauthnCredential);
  return rows.find((row) => row.id === id);
};

describe('credential repository', () => {
  it('finds a passkey by its credential ID', async () => {
    const inserted = await insertCredential(0);
    await insertCredential(0);

    expect(await repository.findByCredentialId(inserted.credentialId)).toEqual(inserted);
    expect(await repository.findByCredentialId(randomBytes(16))).toBeUndefined();
  });

  it.each([
    ['0 → 0', 0, 0],
    ['0 → 1', 0, 1],
    ['5 → 6', 5, 6],
  ])('records a use whose counter advances (%s)', async (_case, before, after) => {
    const { id } = await insertCredential(before);

    const recorded = await repository.recordUse({
      id,
      signCount: after,
      backedUp: true,
      now: usedAt,
    });

    expect(recorded).toBe(true);
    expect(await stored(id)).toMatchObject({
      signCount: after,
      backedUp: true,
      lastUsedAt: usedAt,
    });
  });

  it.each([
    ['5 → 5', 5, 5],
    ['5 → 4', 5, 4],
    ['5 → 0', 5, 0],
  ])('writes nothing when the counter does not advance (%s)', async (_case, before, after) => {
    const { id } = await insertCredential(before);

    const recorded = await repository.recordUse({
      id,
      signCount: after,
      backedUp: true,
      now: usedAt,
    });

    expect(recorded).toBe(false);
    expect(await stored(id)).toMatchObject({
      signCount: before,
      backedUp: false,
      lastUsedAt: null,
    });
  });

  it('records only one of two uses with the same counter', async () => {
    const { id } = await insertCredential(5);

    const outcomes = await Promise.all([
      repository.recordUse({ id, signCount: 6, backedUp: false, now: usedAt }),
      repository.recordUse({ id, signCount: 6, backedUp: false, now: usedAt }),
    ]);

    expect(outcomes.toSorted()).toEqual([false, true]);
  });

  it('lists passkeys oldest first', async () => {
    const newer = await repository.add(newCredential({ nickname: 'Laptop', registeredAt: usedAt }));
    const older = await repository.add(newCredential({ nickname: 'iPhone' }));

    const listed = await repository.list();

    expect(listed.map((row) => row.id)).toEqual([older?.id, newer?.id]);
  });

  it('reads the user handle stored at setup', async () => {
    const handle = generateUserHandle();
    await db.update(appSettings).set({ webauthnUserHandle: handle });

    expect(await repository.userHandle()).toEqual(handle);
  });

  it('fails when setup never stored a user handle', async () => {
    await expect(repository.userHandle()).rejects.toThrow('WebAuthn user handle');
  });

  it('adds a passkey once per credential ID', async () => {
    const credential = newCredential({ nickname: 'iPhone' });

    const added = await repository.add(credential);
    const duplicate = await repository.add({ ...credential, nickname: 'Copy' });

    expect(added).toMatchObject({ credentialId: credential.credentialId, nickname: 'iPhone' });
    expect(duplicate).toBeUndefined();
    expect(await repository.list()).toEqual([added]);
  });

  it('renames a passkey', async () => {
    const { id } = await insertCredential(0);

    const renamed = await repository.rename({ id, nickname: 'Work laptop' });

    expect(renamed).toMatchObject({ id, nickname: 'Work laptop' });
    expect(await stored(id)).toMatchObject({ nickname: 'Work laptop' });
    expect(await repository.rename({ id: randomUUID(), nickname: 'Ghost' })).toBeUndefined();
  });

  it('removes a passkey while another one remains', async () => {
    const kept = await insertCredential(0, 'iPhone');
    const removed = await insertCredential(0, 'Laptop');

    expect(await repository.remove(removed.id)).toEqual({ outcome: 'removed', nickname: 'Laptop' });
    expect((await repository.list()).map((row) => row.id)).toEqual([kept.id]);
  });

  it('never removes the last passkey', async () => {
    const { id } = await insertCredential(0);

    expect(await repository.remove(id)).toEqual({ outcome: 'last-passkey' });
    expect(await stored(id)).toBeDefined();
  });

  it('reports an unknown id', async () => {
    await insertCredential(0);

    expect(await repository.remove(randomUUID())).toEqual({ outcome: 'not-found' });
    expect(await repository.list()).toHaveLength(1);
  });

  it('removes only one of the last two passkeys when both are removed at once', async () => {
    const first = await insertCredential(0, 'iPhone');
    const second = await insertCredential(0, 'Laptop');

    const outcomes = await Promise.all([repository.remove(first.id), repository.remove(second.id)]);

    expect(outcomes.map((removal) => removal.outcome).toSorted()).toEqual([
      'last-passkey',
      'removed',
    ]);
    expect(await repository.list()).toHaveLength(1);
  });
});
