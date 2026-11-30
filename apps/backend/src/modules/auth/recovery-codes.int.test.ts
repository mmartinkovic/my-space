import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { recoveryCode } from '../../db/schema/index.ts';
import {
  createRecoveryCodeRepository,
  hashRecoveryCode,
  issueRecoveryCodes,
  normalizeRecoveryCode,
} from './recovery-codes.ts';

const database = await createTestDatabase();
const { db } = database;
const repository = createRecoveryCodeRepository(db);

afterAll(async () => {
  await database.drop();
});

beforeEach(async () => {
  await db.delete(recoveryCode);
});

const hashOf = (code: string) => {
  const normalized = normalizeRecoveryCode(code);
  if (normalized === undefined) {
    throw new Error(`not a recovery code: ${code}`);
  }
  return hashRecoveryCode(normalized);
};

describe('recovery codes in the database', () => {
  it('stores one unused batch of SHA-256 hashes and no plaintext', async () => {
    const codes = await issueRecoveryCodes(repository);

    const rows = await db.select().from(recoveryCode);
    expect(rows).toHaveLength(codes.length);
    expect(new Set(rows.map((row) => row.batchId)).size).toBe(1);
    expect(rows.every((row) => row.usedAt === null)).toBe(true);
    expect(rows.map((row) => row.codeHash.toString('hex')).sort()).toEqual(
      codes.map((code) => hashOf(code).toString('hex')).sort(),
    );
    const stored = JSON.stringify(rows.map((row) => row.codeHash.toString('latin1')));
    for (const code of codes) {
      expect(stored).not.toContain(code.replaceAll('-', ''));
    }
  });

  it('replaces the previous batch completely', async () => {
    const first = await issueRecoveryCodes(repository);
    const second = await issueRecoveryCodes(repository);

    const storedHashes = (await db.select().from(recoveryCode)).map((row) =>
      row.codeHash.toString('hex'),
    );
    expect(storedHashes.sort()).toEqual(second.map((code) => hashOf(code).toString('hex')).sort());
    expect(
      storedHashes.filter((hash) => first.some((code) => hashOf(code).toString('hex') === hash)),
    ).toEqual([]);
  });

  it('consumes a code once and leaves the rest of the batch unused', async () => {
    const codes = await issueRecoveryCodes(repository);
    const codeHash = hashOf(codes[0] ?? '');
    const now = new Date('2026-03-01T12:00:00Z');

    expect(await repository.consume({ codeHash, now })).toBe(true);
    expect(await repository.consume({ codeHash, now })).toBe(false);

    const rows = await db.select().from(recoveryCode);
    expect(rows.filter((row) => row.usedAt !== null)).toEqual([
      expect.objectContaining({ codeHash, usedAt: now }),
    ]);
  });

  it('does not consume a code of a replaced batch', async () => {
    const [oldCode] = await issueRecoveryCodes(repository);
    await issueRecoveryCodes(repository);

    expect(await repository.consume({ codeHash: hashOf(oldCode ?? ''), now: new Date() })).toBe(
      false,
    );
  });

  it('keeps the old batch when the new one cannot be stored', async () => {
    const codes = await issueRecoveryCodes(repository);
    const duplicate = hashOf(codes[0] ?? '');

    await expect(repository.replaceAll([duplicate, duplicate])).rejects.toThrow();

    expect(await db.select().from(recoveryCode)).toHaveLength(codes.length);
  });
});
