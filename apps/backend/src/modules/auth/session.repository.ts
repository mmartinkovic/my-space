import { and, desc, eq, gt } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { session } from '../../db/schema/index.ts';

export type SessionRow = typeof session.$inferSelect;
export type NewSessionRow = typeof session.$inferInsert;

/** Persistence of `session` rows; the service owns token handling and lifetimes. */
export type SessionRepository = {
  readonly insert: (row: NewSessionRow) => Promise<SessionRow>;
  /** The session with this token hash, unless it has expired at `now`. */
  readonly findActiveByTokenHash: (input: {
    readonly tokenHash: Buffer;
    readonly now: Date;
  }) => Promise<SessionRow | undefined>;
  /** Every session that has not expired at `now`, most recently seen first. */
  readonly listActive: (now: Date) => Promise<SessionRow[]>;
  /** Moves `last_seen_at` and `expires_at` forward (sliding expiry). */
  readonly extend: (input: {
    readonly id: string;
    readonly lastSeenAt: Date;
    readonly expiresAt: Date;
  }) => Promise<void>;
  /** Sets `elevated_until`, the end of the session's step-up window. */
  readonly elevate: (input: { readonly id: string; readonly elevatedUntil: Date }) => Promise<void>;
  /** Deletes the session with this token hash, if any. */
  readonly deleteByTokenHash: (tokenHash: Buffer) => Promise<void>;
  /** Deletes the session with this id; `false` when there was none. */
  readonly deleteById: (id: string) => Promise<boolean>;
  /** Deletes every session; returns how many there were. */
  readonly deleteAll: () => Promise<number>;
};

export const createSessionRepository = (db: Database): SessionRepository => ({
  insert: async (row) => {
    const [inserted] = await db.insert(session).values(row).returning();
    if (inserted === undefined) {
      throw new Error('session insert returned no row');
    }
    return inserted;
  },

  findActiveByTokenHash: async ({ tokenHash, now }) => {
    const [found] = await db
      .select()
      .from(session)
      .where(and(eq(session.tokenHash, tokenHash), gt(session.expiresAt, now)))
      .limit(1);
    return found;
  },

  listActive: (now) =>
    db
      .select()
      .from(session)
      .where(gt(session.expiresAt, now))
      .orderBy(desc(session.lastSeenAt), desc(session.createdAt)),

  extend: async ({ id, lastSeenAt, expiresAt }) => {
    await db.update(session).set({ lastSeenAt, expiresAt }).where(eq(session.id, id));
  },

  elevate: async ({ id, elevatedUntil }) => {
    await db.update(session).set({ elevatedUntil }).where(eq(session.id, id));
  },

  deleteByTokenHash: async (tokenHash) => {
    await db.delete(session).where(eq(session.tokenHash, tokenHash));
  },

  deleteById: async (id) => {
    const deleted = await db
      .delete(session)
      .where(eq(session.id, id))
      .returning({ id: session.id });
    return deleted.length > 0;
  },

  deleteAll: async () => {
    const deleted = await db.delete(session).returning({ id: session.id });
    return deleted.length;
  },
});
