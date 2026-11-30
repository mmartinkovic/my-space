import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  hashRecoveryCode,
  issueRecoveryCodes,
  normalizeRecoveryCode,
  recoveryCodeCount,
  type RecoveryCodeRepository,
} from './recovery-codes.ts';

const createCapturingRepository = () => {
  const batches: (readonly Buffer[])[] = [];
  const repository: Pick<RecoveryCodeRepository, 'replaceAll'> = {
    replaceAll: (codeHashes) => {
      batches.push(codeHashes);
      return Promise.resolve();
    },
  };
  return { repository, batches };
};

const normalizeOrThrow = (code: string) => {
  const normalized = normalizeRecoveryCode(code);
  if (normalized === undefined) {
    throw new Error(`not a recovery code: ${code}`);
  }
  return normalized;
};

describe('issueRecoveryCodes', () => {
  it('returns ten distinct codes in display form', async () => {
    const { repository } = createCapturingRepository();

    const codes = await issueRecoveryCodes(repository);

    expect(codes).toHaveLength(recoveryCodeCount);
    expect(new Set(codes).size).toBe(recoveryCodeCount);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/);
    }
  });

  it('stores exactly the hashes of the returned codes, never the codes', async () => {
    const { repository, batches } = createCapturingRepository();

    const codes = await issueRecoveryCodes(repository);

    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual(codes.map((code) => hashRecoveryCode(normalizeOrThrow(code))));
    const stored = Buffer.concat(batches[0] ?? []).toString('latin1');
    for (const code of codes) {
      expect(stored).not.toContain(code.replaceAll('-', ''));
    }
  });

  it('generates a new batch on every call', async () => {
    const { repository } = createCapturingRepository();

    const first = await issueRecoveryCodes(repository);
    const second = await issueRecoveryCodes(repository);

    expect(second.filter((code) => first.includes(code))).toEqual([]);
  });
});

describe('normalizeRecoveryCode', () => {
  it.each([
    ['ABCD-EFGH-IJKL-MN23', 'ABCDEFGHIJKLMN23'],
    ['ABCDEFGHIJKLMN23', 'ABCDEFGHIJKLMN23'],
    ['abcd-efgh-ijkl-mn23', 'ABCDEFGHIJKLMN23'],
    ['  abcd efgh ijkl mn23 ', 'ABCDEFGHIJKLMN23'],
    ['AbCd--EfGh - IjKl\tMn23', 'ABCDEFGHIJKLMN23'],
  ])('%j → %s', (input, expected) => {
    expect(normalizeRecoveryCode(input)).toBe(expected);
  });

  it.each([
    ['empty', ''],
    ['too short', 'ABCD-EFGH-IJKL-MN2'],
    ['too long', 'ABCD-EFGH-IJKL-MN234'],
    ['digit outside base32', 'ABCD-EFGH-IJKL-MN01'],
    ['other separator', 'ABCD.EFGH.IJKL.MN23'],
    ['non-ASCII letter', 'ÁBCD-EFGH-IJKL-MN23'],
  ])('rejects %s', (_case, input) => {
    expect(normalizeRecoveryCode(input)).toBeUndefined();
  });
});

describe('hashRecoveryCode', () => {
  it('is the SHA-256 of the normalised code, whatever the input spelling', () => {
    const expected = createHash('sha256').update('ABCDEFGHIJKLMN23').digest();

    expect(hashRecoveryCode(normalizeOrThrow('ABCD-EFGH-IJKL-MN23'))).toEqual(expected);
    expect(hashRecoveryCode(normalizeOrThrow('abcd efgh ijkl mn23'))).toEqual(expected);
  });
});
