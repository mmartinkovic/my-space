import { sql } from 'drizzle-orm';
import { bigint, check, pgTable } from 'drizzle-orm/pg-core';
import { instant } from './columns.ts';

/**
 * Telegram updates already processed, so a redelivered webhook request runs only once. Telegram
 * keeps an update for at most 24 hours; `system.cleanup` deletes rows after 7 days.
 */
export const telegramUpdate = pgTable(
  'telegram_update',
  {
    updateId: bigint({ mode: 'number' }).primaryKey(),
    receivedAt: instant().notNull(),
  },
  (table) => [check('telegram_update_id_check', sql`${table.updateId} > 0`)],
);
