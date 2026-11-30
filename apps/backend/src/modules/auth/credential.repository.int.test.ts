import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { webauthnCredential } from '../../db/schema/index.ts';
import { createCredentialRepository } from './credential.repository.ts';

const database = await createTestDatabase();
const { db } = database;
const repository = createCredentialRepository(db);

afterAll(async () => {
  await database.drop();
});

beforeEach(async () => {
  await db.delete(webauthnCredential);
});

const createdAt = new Date('2026-03-01T12:00:00Z');
const usedAt = new Date('2026-03-02T08:00:00Z');

const insertCredential = async (signCount: number) => {
  const [row] = await db
    .insert(webauthnCredential)
    .values({
      credentialId: randomBytes(16),
      publicKey: randomBytes(77),
      signCount,
      transports: ['internal'],
      deviceType: 'singleDevice',
      backedUp: false,
      nickname: 'Laptop',
      createdAt,
    })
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
});
