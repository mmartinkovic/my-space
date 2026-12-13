import { z } from 'zod';

/** How important a deadline is (DATA-MODEL.md `deadline_priority`). */
export const deadlinePriorities = ['low', 'medium', 'high'] as const;

export const deadlinePrioritySchema = z.enum(deadlinePriorities);

/** Lifecycle of a deadline (DATA-MODEL.md `deadline_status`). */
export const deadlineStatuses = ['open', 'done'] as const;

export const deadlineStatusSchema = z.enum(deadlineStatuses);

export type DeadlinePriority = z.infer<typeof deadlinePrioritySchema>;
export type DeadlineStatus = z.infer<typeof deadlineStatusSchema>;
