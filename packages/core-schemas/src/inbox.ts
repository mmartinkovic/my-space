import { z } from 'zod';
import { idSchema } from './common.ts';
import { deadlineIdSchema, deadlineSchema } from './deadlines.ts';

/** Where an inbox item was captured (DATA-MODEL.md `capture_source`). */
export const captureSources = ['app', 'telegram'] as const;

export const captureSourceSchema = z.enum(captureSources);

/** Lifecycle of an inbox item (DATA-MODEL.md `inbox_status`). */
export const inboxStatuses = ['open', 'archived', 'converted'] as const;

export const inboxStatusSchema = z.enum(inboxStatuses);

/** The lists of the inbox: items waiting for triage, and those already triaged. */
export const inboxViews = ['open', 'history'] as const;

export const inboxViewSchema = z.enum(inboxViews);

/** `inbox_item.id`. */
export const inboxItemIdSchema = idSchema('InboxItemId');

/** `POST /api/inbox` — the server finds the link in the body itself. */
export const inboxItemCreateRequestSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});

/** Query of `GET /api/inbox`: the open items unless asked otherwise. */
export const inboxListQuerySchema = z.object({
  view: inboxViewSchema.default('open'),
});

/** An inbox item as the API returns it; timestamps are ISO 8601 UTC. */
export const inboxItemSchema = z.object({
  id: inboxItemIdSchema,
  body: z.string(),
  /** First `http(s)` link in the body; `null` = none. */
  url: z.string().nullable(),
  source: captureSourceSchema,
  status: inboxStatusSchema,
  /** `null` on a `converted` item = that deadline was deleted. */
  convertedDeadlineId: deadlineIdSchema.nullable(),
  /** When the item was archived or converted; `null` = still open. */
  triagedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

/** `GET /api/inbox` — open items by capture time, triaged ones (last 90 days) by triage time. */
export const inboxListResponseSchema = z.object({
  items: z.array(inboxItemSchema),
});

/** `POST /api/inbox/:id/convert-to-deadline` — the triaged item and the deadline made from it. */
export const inboxConversionResponseSchema = z.object({
  item: inboxItemSchema,
  deadline: deadlineSchema,
});

export type CaptureSource = z.infer<typeof captureSourceSchema>;
export type InboxStatus = z.infer<typeof inboxStatusSchema>;
export type InboxView = z.infer<typeof inboxViewSchema>;
export type InboxItemId = z.infer<typeof inboxItemIdSchema>;
export type InboxItemCreateRequest = z.input<typeof inboxItemCreateRequestSchema>;
export type InboxListQuery = z.input<typeof inboxListQuerySchema>;
export type InboxItem = z.infer<typeof inboxItemSchema>;
export type InboxListResponse = z.infer<typeof inboxListResponseSchema>;
export type InboxConversionResponse = z.infer<typeof inboxConversionResponseSchema>;
