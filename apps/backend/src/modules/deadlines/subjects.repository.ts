import { asc, DrizzleQueryError, eq } from 'drizzle-orm';
import pg from 'pg';
import type { Database } from '../../db/client.ts';
import { subject } from '../../db/schema/index.ts';

export type SubjectRow = typeof subject.$inferSelect;

export type SubjectValues = Pick<SubjectRow, 'code' | 'name' | 'color'>;

/** Changed members only; a member left out keeps its value. */
export type SubjectChanges = Partial<SubjectValues & Pick<SubjectRow, 'status'>>;

export type CreateSubjectOutcome =
  | { readonly outcome: 'created'; readonly subject: SubjectRow }
  | { readonly outcome: 'code-taken' };

export type UpdateSubjectOutcome =
  | { readonly outcome: 'updated'; readonly subject: SubjectRow }
  | { readonly outcome: 'not-found' }
  | { readonly outcome: 'code-taken' };

/**
 * School subjects (`subject`). There is no delete: deadlines keep a reference to their subject,
 * so one that is no longer needed is archived.
 */
export type SubjectRepository = {
  /** Every subject: active ones first, then archived, each by code. */
  readonly list: () => Promise<readonly SubjectRow[]>;
  /** Stores a new active subject. */
  readonly create: (values: SubjectValues) => Promise<CreateSubjectOutcome>;
  /** Applies the changes; without any it returns the subject as it is. */
  readonly update: (input: {
    readonly id: string;
    readonly changes: SubjectChanges;
  }) => Promise<UpdateSubjectOutcome>;
};

/** Drizzle wraps the driver error, so the violated constraint is on the `cause`. */
const isCodeTaken = (error: unknown): boolean =>
  error instanceof DrizzleQueryError &&
  error.cause instanceof pg.DatabaseError &&
  error.cause.constraint === 'subject_code_unique';

export const createSubjectRepository = (db: Database): SubjectRepository => {
  /** An UPDATE needs at least one column to set, so an empty change only reads the row. */
  const applyChanges = async (id: string, changes: SubjectChanges): Promise<SubjectRow[]> =>
    Object.keys(changes).length === 0
      ? db.select().from(subject).where(eq(subject.id, id))
      : db.update(subject).set(changes).where(eq(subject.id, id)).returning();

  return {
    // The enum sorts in its declaration order: `active` before `archived`.
    list: () => db.select().from(subject).orderBy(asc(subject.status), asc(subject.code)),

    create: async (values) => {
      const [row] = await db
        .insert(subject)
        .values(values)
        .onConflictDoNothing({ target: subject.code })
        .returning();
      return row === undefined ? { outcome: 'code-taken' } : { outcome: 'created', subject: row };
    },

    update: async ({ id, changes }) => {
      try {
        const [row] = await applyChanges(id, changes);
        return row === undefined ? { outcome: 'not-found' } : { outcome: 'updated', subject: row };
      } catch (error) {
        if (isCodeTaken(error)) {
          return { outcome: 'code-taken' };
        }
        throw error;
      }
    },
  };
};
