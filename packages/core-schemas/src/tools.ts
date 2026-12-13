import { z } from 'zod';

/** One request header as the backend received it; the name is lower case. */
export const requestHeaderSchema = z.object({ name: z.string(), value: z.string() });

/** `GET /api/tools/whoami` — how the server sees the request of the signed-in owner. */
export const whoamiResponseSchema = z.object({
  /** Client address behind the trusted proxy; IPv4 even when it arrived IPv4-mapped. */
  ip: z.union([z.ipv4(), z.ipv6()]),
  ipVersion: z.union([z.literal(4), z.literal(6)]),
  /** Sorted by name, without credentials and proxy headers (SECURITY.md §2 I4). */
  headers: z.array(requestHeaderSchema),
});

export type RequestHeader = z.infer<typeof requestHeaderSchema>;
export type WhoamiResponse = z.infer<typeof whoamiResponseSchema>;
