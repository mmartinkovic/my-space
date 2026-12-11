import { z } from 'zod';

const key = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const seconds = z.number().nonnegative();
/** OpenF1 writes times with an offset, e.g. `2026-03-08T04:00:00+00:00`. */
const timestamp = z.iso.datetime({ offset: true });

const sessionSchema = z.object({
  session_key: key,
  meeting_key: key,
  /** `Practice 1` … `Race`; pre-season testing has `Day 1` … */
  session_name: z.string().min(1),
  date_start: timestamp,
  date_end: timestamp,
  country_name: z.string(),
  location: z.string(),
  year: z.number().int(),
  is_cancelled: z.boolean(),
});

export type OpenF1RawSession = z.output<typeof sessionSchema>;

/** `GET /sessions?year=YYYY` (DATA-SOURCES.md §4). */
export const sessionsSchema = z.array(sessionSchema);

/** Q1, Q2, Q3 (sprint qualifying: SQ1, SQ2, SQ3); `null` where the driver set no time. */
const segments = <Item extends z.ZodType>(item: Item) => z.tuple([item, item, item]);

const sessionResultRowSchema = z.object({
  session_key: key,
  driver_number: key,
  /** A string such as `RT` and `null` both mean not classified. */
  position: z.union([key, z.string()]).nullable(),
  number_of_laps: count.nullable(),
  /** Race and sprint only. */
  points: z.number().nonnegative().optional(),
  dnf: z.boolean(),
  dns: z.boolean(),
  dsq: z.boolean(),
  /** Race and sprint: total time; practice: fastest lap; qualifying: fastest lap per segment. */
  duration: z.union([seconds.nullable(), segments(seconds.nullable())]),
  /** Seconds, or for a lapped driver a text such as `+1 LAP` / `+2 LAPS`. */
  gap_to_leader: z.union([z.union([seconds, z.string()]).nullable(), segments(seconds.nullable())]),
});

export type OpenF1RawResultRow = z.output<typeof sessionResultRowSchema>;

/** `GET /session_result?session_key=K` (DATA-SOURCES.md §4). */
export const sessionResultSchema = z.array(sessionResultRowSchema);

/** OpenF1 answers a query without matches with `404` and this body. */
export const noResultsSchema = z
  .object({ detail: z.literal('No results found.') })
  .transform((): never[] => []);
