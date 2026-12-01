import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, count, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Database, Transaction } from '../../db/client.ts';
import { recoveryCode } from '../../db/schema/index.ts';

/** Codes per batch (ADR 0005). */
export const recoveryCodeCount = 10;

/** 80 bits = 10 bytes = exactly 16 base32 characters (D1: brute force is hopeless). */
const codeBytes = 10;
/** RFC 4648 base32: no 0/1/8/9, so 0↔O and 1↔I cannot be confused. */
const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const groupLength = 4;

const normalizedCodeSchema = z
  .string()
  .regex(/^[A-Z2-7]{16}$/)
  .brand<'NormalizedRecoveryCode'>();

/** A recovery code without separators, upper-case: the only form that is hashed. */
export type NormalizedRecoveryCode = z.infer<typeof normalizedCodeSchema>;

const toBase32 = (bytes: Uint8Array): string => {
  let output = '';
  let buffer = 0;
  let bufferedBits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bufferedBits += 8;
    while (bufferedBits >= 5) {
      bufferedBits -= 5;
      output += base32Alphabet.charAt((buffer >>> bufferedBits) & 0b11111);
    }
    buffer &= (1 << bufferedBits) - 1;
  }
  return output;
};

/** `ABCDEFGHIJKLMNOP` → `ABCD-EFGH-IJKL-MNOP` for display. */
const formatForDisplay = (code: string): string =>
  Array.from({ length: code.length / groupLength }, (_, group) =>
    code.slice(group * groupLength, (group + 1) * groupLength),
  ).join('-');

/**
 * Accepts what people type: spaces, dashes and lower case are ignored (features/auth.md).
 * `undefined` when the rest is not a well-formed code.
 */
export const normalizeRecoveryCode = (input: string): NormalizedRecoveryCode | undefined => {
  const parsed = normalizedCodeSchema.safeParse(input.replace(/[\s-]/g, '').toUpperCase());
  return parsed.success ? parsed.data : undefined;
};

/** SHA-256: the codes carry 80 random bits, so a slow password hash is unnecessary (ADR 0005). */
export const hashRecoveryCode = (code: NormalizedRecoveryCode): Buffer =>
  createHash('sha256').update(code, 'utf8').digest();

/**
 * Deletes every stored code and inserts the given hashes as one new batch. Runs inside the
 * caller's transaction, so the batch is replaced together with the caller's other writes.
 */
export const replaceRecoveryCodes = async (
  transaction: Transaction,
  codeHashes: readonly Buffer[],
): Promise<void> => {
  const batchId = randomUUID();
  await transaction.delete(recoveryCode);
  await transaction
    .insert(recoveryCode)
    .values(codeHashes.map((codeHash) => ({ batchId, codeHash })));
};

/** Persistence of `recovery_code`; only hashes ever reach it. */
export type RecoveryCodeRepository = {
  /** Deletes every stored code and inserts the given hashes as one new batch, atomically. */
  readonly replaceAll: (codeHashes: readonly Buffer[]) => Promise<void>;
  /**
   * Marks the unused code with this hash as used at `now`; `false` when no unused code has it
   * (unknown, already used or replaced). One conditional `UPDATE`, so of two concurrent uses of
   * the same code only one succeeds.
   */
  readonly consume: (input: { readonly codeHash: Buffer; readonly now: Date }) => Promise<boolean>;
  /** Unused codes; only the current batch is ever stored. */
  readonly countUnused: () => Promise<number>;
};

export const createRecoveryCodeRepository = (db: Database): RecoveryCodeRepository => ({
  replaceAll: async (codeHashes) => {
    await db.transaction((transaction) => replaceRecoveryCodes(transaction, codeHashes));
  },

  consume: async ({ codeHash, now }) => {
    const used = await db
      .update(recoveryCode)
      .set({ usedAt: now })
      .where(and(eq(recoveryCode.codeHash, codeHash), isNull(recoveryCode.usedAt)))
      .returning({ id: recoveryCode.id });
    return used.length > 0;
  },

  countUnused: async () => {
    const [row] = await db
      .select({ unused: count() })
      .from(recoveryCode)
      .where(isNull(recoveryCode.usedAt));
    return row?.unused ?? 0;
  },
});

export type RecoveryCodeBatch = {
  /** Display form (`ABCD-EFGH-IJKL-MNOP`): shown to the owner once, never stored or logged. */
  readonly displayCodes: readonly string[];
  /** What is stored: SHA-256 of each normalised code, in the same order. */
  readonly codeHashes: readonly Buffer[];
};

/** Generates a fresh batch of `recoveryCodeCount` codes without storing it. */
export const generateRecoveryCodes = (): RecoveryCodeBatch => {
  const codes = Array.from({ length: recoveryCodeCount }, () =>
    normalizedCodeSchema.parse(toBase32(randomBytes(codeBytes))),
  );
  return { displayCodes: codes.map(formatForDisplay), codeHashes: codes.map(hashRecoveryCode) };
};

/**
 * Generates a new batch, stores its hashes in place of the old batch and returns the codes in
 * display form. The plaintext exists only in this return value.
 */
export const issueRecoveryCodes = async (
  repository: Pick<RecoveryCodeRepository, 'replaceAll'>,
): Promise<readonly string[]> => {
  const { displayCodes, codeHashes } = generateRecoveryCodes();
  await repository.replaceAll(codeHashes);
  return displayCodes;
};
