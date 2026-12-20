import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, instant, primaryId } from './columns.ts';
import { captureSourceEnum, inboxStatusEnum } from './enums.ts';
import { deadline } from './school.ts';

/** A captured thought or link, waiting to be triaged (features/inbox.md). */
export const inboxItem = pgTable(
  'inbox_item',
  {
    id: primaryId(),
    body: text().notNull(),
    /** First link found in `body`; NULL = none. Never fetched by the server. */
    url: text(),
    source: captureSourceEnum().notNull(),
    status: inboxStatusEnum().notNull().default('open'),
    /** The deadline made from the item; NULL on a `converted` item = that deadline was deleted. */
    convertedDeadlineId: uuid().references(() => deadline.id, { onDelete: 'set null' }),
    /** When the item was archived or converted; NULL exactly while `status` is `open`. */
    triagedAt: instant(),
    createdAt: createdAt(),
  },
  (table) => [
    check('inbox_item_body_check', sql`char_length(${table.body}) BETWEEN 1 AND 4000`),
    check('inbox_item_url_check', sql`${table.url} ~ '^https?://'`),
    check(
      'inbox_item_triaged_at_check',
      sql`(${table.status} = 'open') = (${table.triagedAt} IS NULL)`,
    ),
    check(
      'inbox_item_converted_check',
      sql`${table.convertedDeadlineId} IS NULL OR ${table.status} = 'converted'`,
    ),
    index('inbox_item_open_created_at_idx')
      .on(table.createdAt)
      .where(sql`${table.status} = 'open'`),
    index('inbox_item_converted_deadline_id_idx').on(table.convertedDeadlineId),
  ],
);
