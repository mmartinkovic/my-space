import { sql } from 'drizzle-orm';
import { char, check, index, pgTable, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, instant, primaryId } from './columns.ts';
import { deadlinePriorityEnum, deadlineStatusEnum, subjectStatusEnum } from './enums.ts';

/** A course of study that deadlines can belong to. Archived, never deleted, while in use. */
export const subject = pgTable(
  'subject',
  {
    id: primaryId(),
    /** Short code shown in the UI, e.g. `PRPR`. */
    code: text().notNull().unique('subject_code_unique'),
    name: text().notNull(),
    /** Lower-case `#rrggbb`. */
    color: char({ length: 7 }).notNull(),
    status: subjectStatusEnum().notNull().default('active'),
  },
  (table) => [check('subject_color_check', sql`${table.color} ~ '^#[0-9a-f]{6}$'`)],
);

/** A school deadline. Its reminders are `notification` rows created by the reminder planner. */
export const deadline = pgTable(
  'deadline',
  {
    id: primaryId(),
    title: text().notNull(),
    /** NULL = no subject. */
    subjectId: uuid().references(() => subject.id, { onDelete: 'restrict' }),
    dueAt: instant().notNull(),
    priority: deadlinePriorityEnum().notNull().default('medium'),
    status: deadlineStatusEnum().notNull().default('open'),
    /** Set exactly when `status` is `done`. */
    completedAt: instant(),
    notes: text().notNull().default(''),
    /**
     * NULL = use `app_settings.deadline_reminder_offsets_days`; an empty array = no reminders.
     * The range of each offset is validated by zod.
     */
    reminderOffsetsDays: smallint().array(),
    createdAt: createdAt(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (table) => [
    check('deadline_title_check', sql`char_length(${table.title}) BETWEEN 1 AND 200`),
    check(
      'deadline_completed_at_check',
      sql`(${table.status} = 'done') = (${table.completedAt} IS NOT NULL)`,
    ),
    index('deadline_status_due_at_idx').on(table.status, table.dueAt),
    index('deadline_subject_id_idx').on(table.subjectId),
  ],
);
