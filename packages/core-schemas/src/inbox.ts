import { z } from 'zod';

/** Where an inbox item was captured (DATA-MODEL.md `capture_source`). */
export const captureSources = ['app', 'telegram'] as const;

export const captureSourceSchema = z.enum(captureSources);

/** Lifecycle of an inbox item (DATA-MODEL.md `inbox_status`). */
export const inboxStatuses = ['open', 'archived', 'converted'] as const;

export const inboxStatusSchema = z.enum(inboxStatuses);

export type CaptureSource = z.infer<typeof captureSourceSchema>;
export type InboxStatus = z.infer<typeof inboxStatusSchema>;
