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

const lapSchema = z.object({
  session_key: key,
  driver_number: key,
  lap_number: key,
  date_start: timestamp.nullable(),
  lap_duration: seconds.nullable(),
  duration_sector_1: seconds.nullable(),
  duration_sector_2: seconds.nullable(),
  duration_sector_3: seconds.nullable(),
  is_pit_out_lap: z.boolean(),
});

export type OpenF1RawLap = z.output<typeof lapSchema>;

/** `GET /laps?session_key=K&driver_number=N` (DATA-SOURCES.md §4). */
export const lapsSchema = z.array(lapSchema);

const stintSchema = z.object({
  session_key: key,
  driver_number: key,
  stint_number: key,
  lap_start: key,
  /** One less than `lap_start` (so 0 at the start) when the tyres did no full lap. */
  lap_end: count,
  /** `SOFT`, `MEDIUM`, `HARD`, `INTERMEDIATE`, `WET` or `UNKNOWN`. */
  compound: z.string().nullable(),
  tyre_age_at_start: count.nullable(),
});

export type OpenF1RawStint = z.output<typeof stintSchema>;

/** `GET /stints?session_key=K` (DATA-SOURCES.md §4). */
export const stintsSchema = z.array(stintSchema);

const driverSchema = z.object({
  session_key: key,
  driver_number: key,
  name_acronym: z.string().min(1),
  first_name: z.string(),
  last_name: z.string(),
  team_name: z.string(),
  /** `RRGGBB` without `#`. */
  team_colour: z.string().nullable(),
});

export type OpenF1RawDriver = z.output<typeof driverSchema>;

/** `GET /drivers?session_key=K` (DATA-SOURCES.md §4). */
export const driversSchema = z.array(driverSchema);

const locationSchema = z.object({
  session_key: key,
  driver_number: key,
  date: timestamp,
  x: z.number(),
  y: z.number(),
});

export type OpenF1RawLocation = z.output<typeof locationSchema>;

/** `GET /location?session_key=K&driver_number=N&date>=T1&date<=T2` (DATA-SOURCES.md §4). */
export const locationsSchema = z.array(locationSchema);

/** OpenF1 answers a query without matches with `404` and this body. */
export const noResultsSchema = z
  .object({ detail: z.literal('No results found.') })
  .transform((): never[] => []);
