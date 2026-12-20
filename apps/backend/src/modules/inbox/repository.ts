import { extractFirstUrl } from '@projectu/core-domain';
import type { InboxView } from '@projectu/core-schemas';
import { and, desc, eq, gte, ne } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { inboxItem } from '../../db/schema/index.ts';
import {
  createDeadlineRepository,
  type DeadlineRow,
  type DeadlineValues,
} from '../deadlines/repository.ts';

export type InboxItemRow = typeof inboxItem.$inferSelect;

export type ArchiveInboxItemOutcome =
  | { readonly outcome: 'archived'; readonly item: InboxItemRow }
  | { readonly outcome: 'not-found' }
  /** The item was already archived or converted. */
  | { readonly outcome: 'not-open' };

export type ConvertInboxItemOutcome =
  | {
      readonly outcome: 'converted';
      readonly item: InboxItemRow;
      readonly deadline: DeadlineRow;
    }
  | { readonly outcome: 'not-found' }
  /** The item was already archived or converted. */
  | { readonly outcome: 'not-open' }
  | { readonly outcome: 'unknown-subject' };

/** The history goes back this far (features/inbox.md "Rules"). */
const historyWindowMs = 90 * 24 * 60 * 60 * 1000;

/** Captured thoughts and links (`inbox_item`). It can also run on a caller's transaction. */
export type InboxRepository = {
  /**
   * `open`: every item waiting for triage, the latest captured first. `history`: those archived
   * or converted in the last 90 days, the latest triaged first.
   */
  readonly list: (input: {
    readonly view: InboxView;
    readonly now: Date;
  }) => Promise<readonly InboxItemRow[]>;
  /** Stores a new open item together with the first link of its body. */
  readonly create: (
    input: Pick<InboxItemRow, 'body' | 'source'> & { readonly now: Date },
  ) => Promise<InboxItemRow>;
  readonly archive: (input: {
    readonly id: string;
    readonly now: Date;
  }) => Promise<ArchiveInboxItemOutcome>;
  /**
   * Creates a deadline and marks the item as converted to it, both or neither. The item stays
   * locked meanwhile, so the second of two parallel conversions finds it no longer open.
   */
  readonly convertToDeadline: (input: {
    readonly id: string;
    readonly values: DeadlineValues;
    readonly now: Date;
  }) => Promise<ConvertInboxItemOutcome>;
  /** Deletes an item in any status; `false` when no item has this id. */
  readonly remove: (id: string) => Promise<boolean>;
};

/** Thrown inside the conversion to roll it back after the deadline insert failed. */
class UnknownSubjectError extends Error {
  override readonly name = 'UnknownSubjectError';
}

export const createInboxRepository = (db: Database | Transaction): InboxRepository => ({
  list: ({ view, now }) => {
    if (view === 'open') {
      return db
        .select()
        .from(inboxItem)
        .where(eq(inboxItem.status, 'open'))
        .orderBy(desc(inboxItem.createdAt), desc(inboxItem.id));
    }
    const triagedSince = new Date(now.getTime() - historyWindowMs);
    return db
      .select()
      .from(inboxItem)
      .where(and(ne(inboxItem.status, 'open'), gte(inboxItem.triagedAt, triagedSince)))
      .orderBy(desc(inboxItem.triagedAt), desc(inboxItem.id));
  },

  create: async ({ body, source, now }) => {
    const [row] = await db
      .insert(inboxItem)
      .values({ body, url: extractFirstUrl(body), source, createdAt: now })
      .returning();
    if (row === undefined) {
      throw new Error('inbox_item insert returned no row');
    }
    return row;
  },

  archive: async ({ id, now }) => {
    const [archived] = await db
      .update(inboxItem)
      .set({ status: 'archived', triagedAt: now })
      .where(and(eq(inboxItem.id, id), eq(inboxItem.status, 'open')))
      .returning();
    if (archived !== undefined) {
      return { outcome: 'archived', item: archived };
    }
    const [existing] = await db
      .select({ id: inboxItem.id })
      .from(inboxItem)
      .where(eq(inboxItem.id, id));
    return { outcome: existing === undefined ? 'not-found' : 'not-open' };
  },

  convertToDeadline: async ({ id, values, now }) => {
    try {
      return await db.transaction(async (transaction): Promise<ConvertInboxItemOutcome> => {
        const [locked] = await transaction
          .select({ status: inboxItem.status })
          .from(inboxItem)
          .where(eq(inboxItem.id, id))
          .for('update');
        if (locked === undefined) {
          return { outcome: 'not-found' };
        }
        if (locked.status !== 'open') {
          return { outcome: 'not-open' };
        }
        const creation = await createDeadlineRepository(transaction).create({ values, now });
        if (creation.outcome === 'unknown-subject') {
          throw new UnknownSubjectError();
        }
        const [converted] = await transaction
          .update(inboxItem)
          .set({ status: 'converted', convertedDeadlineId: creation.deadline.id, triagedAt: now })
          .where(eq(inboxItem.id, id))
          .returning();
        if (converted === undefined) {
          throw new Error('inbox_item update returned no row for a locked item');
        }
        return { outcome: 'converted', item: converted, deadline: creation.deadline };
      });
    } catch (error) {
      if (error instanceof UnknownSubjectError) {
        return { outcome: 'unknown-subject' };
      }
      throw error;
    }
  },

  remove: async (id) => {
    const deleted = await db
      .delete(inboxItem)
      .where(eq(inboxItem.id, id))
      .returning({ id: inboxItem.id });
    return deleted.length > 0;
  },
});
