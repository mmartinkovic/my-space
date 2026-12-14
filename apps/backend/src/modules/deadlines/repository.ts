import type { DeadlineStatus } from '@projectu/core-schemas';
import { and, asc, desc, DrizzleQueryError, eq, gte, sql } from 'drizzle-orm';
import pg from 'pg';
import type { Database, Transaction } from '../../db/client.ts';
import { deadline } from '../../db/schema/index.ts';

export type DeadlineRow = typeof deadline.$inferSelect;

/** The part of a deadline that the owner edits. */
export type DeadlineValues = Pick<
  DeadlineRow,
  'title' | 'subjectId' | 'dueAt' | 'priority' | 'notes' | 'reminderOffsetsDays'
>;

/** Changed members only; a member left out keeps its value. */
export type DeadlineChanges = Partial<DeadlineValues & Pick<DeadlineRow, 'status'>>;

export type CreateDeadlineOutcome =
  | { readonly outcome: 'created'; readonly deadline: DeadlineRow }
  | { readonly outcome: 'unknown-subject' };

export type UpdateDeadlineOutcome =
  | { readonly outcome: 'updated'; readonly deadline: DeadlineRow }
  | { readonly outcome: 'not-found' }
  | { readonly outcome: 'unknown-subject' };

/** The "Done" list goes back this far (features/deadlines.md "Rules"). */
const doneListWindowMs = 60 * 24 * 60 * 60 * 1000;

/**
 * School deadlines (`deadline`). It can be created on a caller's transaction; there the outcome
 * `unknown-subject` means a statement failed, so the caller must roll that transaction back.
 */
export type DeadlineRepository = {
  /**
   * `open`: every open deadline, the earliest due first (so overdue ones lead). `done`: those
   * completed in the last 60 days, the latest completed first.
   */
  readonly list: (input: {
    readonly status: DeadlineStatus;
    /** Left out = deadlines of every subject and those without one. */
    readonly subjectId?: string;
    readonly now: Date;
  }) => Promise<readonly DeadlineRow[]>;
  /** `undefined` when no deadline has this id. */
  readonly get: (id: string) => Promise<DeadlineRow | undefined>;
  /** Stores a new open deadline. */
  readonly create: (input: {
    readonly values: DeadlineValues;
    readonly now: Date;
  }) => Promise<CreateDeadlineOutcome>;
  /**
   * Applies the changes. Status `done` completes the deadline at `now` (one that is already done
   * keeps its completion time); `open` clears the completion time.
   */
  readonly update: (input: {
    readonly id: string;
    readonly changes: DeadlineChanges;
    readonly now: Date;
  }) => Promise<UpdateDeadlineOutcome>;
  /** Deletes a deadline; `false` when no deadline has this id. */
  readonly remove: (id: string) => Promise<boolean>;
};

/** Drizzle wraps the driver error, so the violated constraint is on the `cause`. */
const isUnknownSubject = (error: unknown): boolean =>
  error instanceof DrizzleQueryError &&
  error.cause instanceof pg.DatabaseError &&
  error.cause.constraint === 'deadline_subject_id_subject_id_fk';

const completedAtFor = (status: DeadlineStatus, now: Date) =>
  status === 'done'
    ? sql`coalesce(${deadline.completedAt}, ${sql.param(now, deadline.completedAt)})`
    : null;

export const createDeadlineRepository = (db: Database | Transaction): DeadlineRepository => ({
  list: ({ status, subjectId, now }) => {
    const ofSubject = subjectId === undefined ? undefined : eq(deadline.subjectId, subjectId);
    if (status === 'open') {
      return db
        .select()
        .from(deadline)
        .where(and(eq(deadline.status, 'open'), ofSubject))
        .orderBy(asc(deadline.dueAt), asc(deadline.id));
    }
    const completedSince = new Date(now.getTime() - doneListWindowMs);
    return db
      .select()
      .from(deadline)
      .where(and(eq(deadline.status, 'done'), gte(deadline.completedAt, completedSince), ofSubject))
      .orderBy(desc(deadline.completedAt), desc(deadline.id));
  },

  get: async (id) => {
    const [row] = await db.select().from(deadline).where(eq(deadline.id, id));
    return row;
  },

  create: async ({ values, now }) => {
    try {
      const [row] = await db
        .insert(deadline)
        .values({ ...values, createdAt: now, updatedAt: now })
        .returning();
      if (row === undefined) {
        throw new Error('deadline insert returned no row');
      }
      return { outcome: 'created', deadline: row };
    } catch (error) {
      if (isUnknownSubject(error)) {
        return { outcome: 'unknown-subject' };
      }
      throw error;
    }
  },

  update: async ({ id, changes, now }) => {
    const completion =
      changes.status === undefined ? {} : { completedAt: completedAtFor(changes.status, now) };
    try {
      const [row] = await db
        .update(deadline)
        .set({ ...changes, ...completion, updatedAt: now })
        .where(eq(deadline.id, id))
        .returning();
      return row === undefined ? { outcome: 'not-found' } : { outcome: 'updated', deadline: row };
    } catch (error) {
      if (isUnknownSubject(error)) {
        return { outcome: 'unknown-subject' };
      }
      throw error;
    }
  },

  remove: async (id) => {
    const deleted = await db
      .delete(deadline)
      .where(eq(deadline.id, id))
      .returning({ id: deadline.id });
    return deleted.length > 0;
  },
});
