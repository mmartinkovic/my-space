import { z } from 'zod';
import { subjectIdSchema } from './deadlines.ts';

/** Lifecycle of a subject (DATA-MODEL.md `subject_status`). */
export const subjectStatuses = ['active', 'archived'] as const;

export const subjectStatusSchema = z.enum(subjectStatuses);

/** Short code shown in the UI, e.g. `PRPR`. */
const codeSchema = z.string().regex(/^[A-Z0-9]{1,16}$/, {
  error: 'Must be 1 to 16 uppercase letters or digits',
});

const nameSchema = z.string().trim().min(1).max(100);

const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/, {
  error: 'Must be a lower-case #rrggbb colour',
});

/** `POST /api/subjects` — a new subject is always active. */
export const subjectCreateRequestSchema = z.object({
  code: codeSchema,
  name: nameSchema,
  color: colorSchema,
});

/** `PATCH /api/subjects/:id` — changes only the members that are present. */
export const subjectUpdateRequestSchema = z.object({
  code: codeSchema.exactOptional(),
  name: nameSchema.exactOptional(),
  color: colorSchema.exactOptional(),
  status: subjectStatusSchema.exactOptional(),
});

/** A subject as the API returns it. */
export const subjectSchema = z.object({
  id: subjectIdSchema,
  code: z.string(),
  name: z.string(),
  /** Lower-case `#rrggbb`. */
  color: z.string(),
  status: subjectStatusSchema,
});

/** `GET /api/subjects` — active ones first, then archived, each by code. */
export const subjectListResponseSchema = z.object({
  subjects: z.array(subjectSchema),
});

export type SubjectStatus = z.infer<typeof subjectStatusSchema>;
export type SubjectCreateRequest = z.input<typeof subjectCreateRequestSchema>;
export type SubjectUpdateRequest = z.input<typeof subjectUpdateRequestSchema>;
export type Subject = z.infer<typeof subjectSchema>;
export type SubjectListResponse = z.infer<typeof subjectListResponseSchema>;
