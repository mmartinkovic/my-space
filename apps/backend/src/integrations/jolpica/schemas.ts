import { z } from 'zod';

/** Jolpica sends every number as a string. */
const integerString = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));

const coordinate = (limit: number) =>
  z
    .string()
    .regex(/^-?\d+(\.\d+)?$/)
    .transform(Number)
    .pipe(z.number().min(-limit).max(limit));

/**
 * Start of a session or race. `time` is UTC (`Z`); it is missing in old seasons and may be missing
 * while a new calendar has dates but no times yet.
 */
const sessionStartSchema = z.object({
  date: z.iso.date(),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}:\d{2}Z$/)
    .optional(),
});

export type JolpicaSessionStart = z.output<typeof sessionStartSchema>;

const circuitSchema = z.object({
  circuitId: z.string().min(1),
  url: z.url({ protocol: /^https?$/ }),
  circuitName: z.string().min(1),
  Location: z.object({
    lat: coordinate(90),
    long: coordinate(180),
    locality: z.string().min(1),
    country: z.string().min(1),
  }),
});

const raceSchema = z.object({
  season: integerString,
  round: integerString,
  raceName: z.string().min(1),
  Circuit: circuitSchema,
  ...sessionStartSchema.shape,
  FirstPractice: sessionStartSchema.optional(),
  SecondPractice: sessionStartSchema.optional(),
  ThirdPractice: sessionStartSchema.optional(),
  SprintQualifying: sessionStartSchema.optional(),
  Sprint: sessionStartSchema.optional(),
  Qualifying: sessionStartSchema.optional(),
});

export type JolpicaRace = z.output<typeof raceSchema>;

/** `GET /{season}/races/` (DATA-SOURCES.md §3). */
export const seasonScheduleSchema = z
  .object({
    MRData: z.object({
      total: integerString,
      RaceTable: z.object({ Races: z.array(raceSchema) }),
    }),
  })
  .refine(({ MRData }) => MRData.total <= MRData.RaceTable.Races.length, {
    error: 'schedule is cut off by pagination',
  });

export type JolpicaSeasonSchedule = z.output<typeof seasonScheduleSchema>;

/** One winner of a race; `laps` is the distance the winner covered. */
const winnerSchema = z.object({
  position: z.literal('1'),
  laps: integerString,
  Driver: z.object({
    driverId: z.string().min(1),
    givenName: z.string().min(1),
    familyName: z.string().min(1),
  }),
  Constructor: z.object({
    constructorId: z.string().min(1),
    name: z.string().min(1),
  }),
});

const wonRaceSchema = z.object({
  season: integerString,
  round: integerString,
  raceName: z.string().min(1),
  date: z.iso.date(),
  // Two drivers share the win when they shared the car (the last time in 1957).
  Results: z.tuple([winnerSchema], winnerSchema),
});

export type JolpicaWonRace = z.output<typeof wonRaceSchema>;

/**
 * `GET /circuits/{circuitId}/results/1/` (DATA-SOURCES.md §3). `total` counts winners, not races:
 * a shared win counts twice.
 */
export const circuitWinnersSchema = z
  .object({
    MRData: z.object({
      total: integerString,
      RaceTable: z.object({ Races: z.array(wonRaceSchema) }),
    }),
  })
  .refine(
    ({ MRData }) =>
      MRData.total <=
      MRData.RaceTable.Races.reduce((count, { Results }) => count + Results.length, 0),
    { error: 'winners are cut off by pagination' },
  );

export type JolpicaCircuitWinners = z.output<typeof circuitWinnersSchema>;
