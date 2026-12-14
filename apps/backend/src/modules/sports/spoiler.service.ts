import { sports, type Sport, type SpoilerSettings } from '@projectu/core-schemas';
import { eq, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { appSettings, eventWatch, spoilerSetting, sportEvent } from '../../db/schema/index.ts';

/** Changed settings only; a sport or member left out keeps its value. */
export type SpoilerSettingsChanges = {
  readonly enabled?: Readonly<Partial<Record<Sport, boolean>>>;
  readonly autoRevealHours?: number;
};

export type MarkWatchedOutcome = 'watched' | 'event-not-found';

/** The owner's spoiler state: settings per sport and the events marked as watched. */
export type SpoilerService = {
  readonly readSettings: () => Promise<SpoilerSettings>;
  /** Applies all changes in one transaction and returns the settings after it. */
  readonly updateSettings: (changes: SpoilerSettingsChanges) => Promise<SpoilerSettings>;
  /** Idempotent: an event that is already watched keeps the time of its first mark. */
  readonly markWatched: (eventId: string) => Promise<MarkWatchedOutcome>;
  /** Idempotent: an event that is not watched, or does not exist, stays that way. */
  readonly unmarkWatched: (eventId: string) => Promise<void>;
};

export type SpoilerServiceOptions = {
  /** A transaction makes the writes part of the caller's. */
  readonly db: Database | Transaction;
  readonly clock: () => Date;
};

/** `lock` keeps other updates of the settings waiting until the transaction ends. */
const readAutoRevealHours = async (
  db: Database | Transaction,
  { lock }: { readonly lock: boolean },
): Promise<number> => {
  const query = db.select({ hours: appSettings.spoilerAutoRevealHours }).from(appSettings);
  const [stored] = await (lock ? query.for('update') : query);
  if (stored === undefined) {
    throw new Error('app_settings has no row');
  }
  return stored.hours;
};

/** Spoiler mode of every sport. One without a row is protected: hiding is the safe side. */
const readEnabled = async (db: Database | Transaction): Promise<SpoilerSettings['enabled']> => {
  const stored = await db.select().from(spoilerSetting);
  const isEnabled = (sport: Sport): boolean =>
    stored.find((row) => row.sport === sport)?.enabled ?? true;
  return { football: isEnabled('football'), f1: isEnabled('f1') };
};

const toSettingRows = (
  enabled: NonNullable<SpoilerSettingsChanges['enabled']>,
): (typeof spoilerSetting.$inferInsert)[] =>
  sports.flatMap((sport) => {
    const isEnabled = enabled[sport];
    return isEnabled === undefined ? [] : [{ sport, enabled: isEnabled }];
  });

export const createSpoilerService = ({ db, clock }: SpoilerServiceOptions): SpoilerService => ({
  readSettings: async () => ({
    enabled: await readEnabled(db),
    autoRevealHours: await readAutoRevealHours(db, { lock: false }),
  }),

  updateSettings: ({ enabled = {}, autoRevealHours }) =>
    db.transaction(async (transaction) => {
      // Concurrent updates run one after another, so each returns what it has just stored.
      const storedHours = await readAutoRevealHours(transaction, { lock: true });
      if (autoRevealHours !== undefined) {
        await transaction
          .update(appSettings)
          .set({ spoilerAutoRevealHours: autoRevealHours, updatedAt: clock() });
      }
      const rows = toSettingRows(enabled);
      if (rows.length > 0) {
        await transaction
          .insert(spoilerSetting)
          .values(rows)
          .onConflictDoUpdate({
            target: spoilerSetting.sport,
            set: { enabled: sql`excluded.enabled` },
          });
      }
      return {
        enabled: await readEnabled(transaction),
        autoRevealHours: autoRevealHours ?? storedHours,
      };
    }),

  markWatched: (eventId) =>
    db.transaction(async (transaction) => {
      // The lock keeps the event from being deleted before its mark is stored.
      const [event] = await transaction
        .select({ id: sportEvent.id })
        .from(sportEvent)
        .where(eq(sportEvent.id, eventId))
        .for('key share');
      if (event === undefined) {
        return 'event-not-found';
      }
      await transaction
        .insert(eventWatch)
        .values({ eventId, watchedAt: clock() })
        .onConflictDoNothing({ target: eventWatch.eventId });
      return 'watched';
    }),

  unmarkWatched: async (eventId) => {
    await db.delete(eventWatch).where(eq(eventWatch.eventId, eventId));
  },
});
