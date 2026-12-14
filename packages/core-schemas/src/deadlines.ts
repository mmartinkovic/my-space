import { z } from 'zod';
import { idSchema } from './common.ts';

/** How important a deadline is (DATA-MODEL.md `deadline_priority`). */
export const deadlinePriorities = ['low', 'medium', 'high'] as const;

export const deadlinePrioritySchema = z.enum(deadlinePriorities);

/** Lifecycle of a deadline (DATA-MODEL.md `deadline_status`). */
export const deadlineStatuses = ['open', 'done'] as const;

export const deadlineStatusSchema = z.enum(deadlineStatuses);

/** `deadline.id`. */
export const deadlineIdSchema = idSchema('DeadlineId');

/** `subject.id`. */
export const subjectIdSchema = idSchema('SubjectId');

const titleSchema = z.string().trim().min(1).max(200);

const notesSchema = z.string().max(4000);

/** An ISO 8601 instant, in UTC or with an offset, parsed to a `Date`. */
const dueAtSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

/**
 * Days before the due date on which a reminder is sent: `null` = the default from the settings,
 * an empty array = no reminders.
 */
const reminderOffsetsDaysSchema = z
  .array(z.int().min(1).max(30))
  .refine((offsets) => new Set(offsets).size === offsets.length, {
    error: 'Duplicate reminder offset',
  })
  .nullable();

/** `POST /api/deadlines` — a new deadline is always open. */
export const deadlineCreateRequestSchema = z.object({
  title: titleSchema,
  /** `null` = no subject. */
  subjectId: subjectIdSchema.nullable().default(null),
  dueAt: dueAtSchema,
  priority: deadlinePrioritySchema.default('medium'),
  notes: notesSchema.default(''),
  reminderOffsetsDays: reminderOffsetsDaysSchema.default(null),
});

/**
 * `PATCH /api/deadlines/:id` — changes only the members that are present. Not derived from the
 * create request with `.partial()`: its defaults would reset the members left out.
 */
export const deadlineUpdateRequestSchema = z.object({
  title: titleSchema.exactOptional(),
  subjectId: subjectIdSchema.nullable().exactOptional(),
  dueAt: dueAtSchema.exactOptional(),
  priority: deadlinePrioritySchema.exactOptional(),
  notes: notesSchema.exactOptional(),
  reminderOffsetsDays: reminderOffsetsDaysSchema.exactOptional(),
  status: deadlineStatusSchema.exactOptional(),
});

/** Query of `GET /api/deadlines`: the "Open" list of all subjects unless asked otherwise. */
export const deadlineListQuerySchema = z.object({
  status: deadlineStatusSchema.default('open'),
  subjectId: subjectIdSchema.exactOptional(),
});

/** A deadline as the API returns it; timestamps are ISO 8601 UTC. */
export const deadlineSchema = z.object({
  id: deadlineIdSchema,
  title: z.string(),
  /** `null` = no subject. */
  subjectId: subjectIdSchema.nullable(),
  dueAt: z.iso.datetime(),
  priority: deadlinePrioritySchema,
  status: deadlineStatusSchema,
  /** `null` = still open. */
  completedAt: z.iso.datetime().nullable(),
  notes: z.string(),
  /** `null` = the default from the settings, an empty array = no reminders. */
  reminderOffsetsDays: z.array(z.int()).nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** `GET /api/deadlines` — open ones by due time, done ones (last 60 days) newest first. */
export const deadlineListResponseSchema = z.object({
  deadlines: z.array(deadlineSchema),
});

export type DeadlinePriority = z.infer<typeof deadlinePrioritySchema>;
export type DeadlineStatus = z.infer<typeof deadlineStatusSchema>;
export type DeadlineId = z.infer<typeof deadlineIdSchema>;
export type SubjectId = z.infer<typeof subjectIdSchema>;
export type DeadlineCreateRequest = z.input<typeof deadlineCreateRequestSchema>;
export type DeadlineUpdateRequest = z.input<typeof deadlineUpdateRequestSchema>;
export type DeadlineListQuery = z.input<typeof deadlineListQuerySchema>;
export type Deadline = z.infer<typeof deadlineSchema>;
export type DeadlineListResponse = z.infer<typeof deadlineListResponseSchema>;
