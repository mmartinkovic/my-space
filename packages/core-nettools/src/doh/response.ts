import { z } from 'zod';

const questionSchema = z.object({
  name: z.string(),
  type: z.int().nonnegative(),
});

const answerSchema = z.object({
  name: z.string(),
  type: z.int().nonnegative(),
  TTL: z.int().nonnegative(),
  data: z.string(),
});

/**
 * DNS-over-HTTPS JSON response of Cloudflare and Google (DATA-SOURCES.md §5). Field names are
 * the providers'; fields the app does not use (`Authority`, `Comment`, …) are dropped.
 */
export const dohResponseSchema = z.object({
  /** DNS response code, see `dnsStatusName`. */
  Status: z.int().nonnegative(),
  /** The answer was truncated. */
  TC: z.boolean(),
  /** Recursion desired. */
  RD: z.boolean(),
  /** Recursion available. */
  RA: z.boolean(),
  /** Every record in the answer was validated with DNSSEC. */
  AD: z.boolean(),
  /** The client asked to skip DNSSEC validation. */
  CD: z.boolean(),
  Question: z.array(questionSchema),
  /** Missing when there is no record to return. */
  Answer: z.array(answerSchema).optional(),
});

export type DohResponse = z.infer<typeof dohResponseSchema>;
export type DohAnswer = z.infer<typeof answerSchema>;
