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

const decimalString = z
  .string()
  .regex(/^\d+(\.\d+)?$/)
  .transform(Number);

/** A time as text. Jolpica sends an empty one or none at all when there is no time. */
const timeText = z
  .string()
  .optional()
  .transform((text) => (text === undefined || text === '' ? null : text));

const driverSchema = z.object({
  driverId: z.string().min(1),
  code: z.string().length(3).optional(),
  permanentNumber: integerString.optional(),
  givenName: z.string().min(1),
  familyName: z.string().min(1),
  nationality: z.string().min(1),
});

export type JolpicaDriver = z.output<typeof driverSchema>;

const constructorSchema = z.object({
  constructorId: z.string().min(1),
  name: z.string().min(1),
  nationality: z.string().min(1),
});

export type JolpicaConstructor = z.output<typeof constructorSchema>;

/** One driver in a race or sprint. */
const raceResultRowSchema = z.object({
  /** A number for every driver, also for one who is not classified. */
  position: integerString.pipe(z.number().positive()),
  /** The position again, or a letter (`R`, `W`, `D`) for a driver who is not classified. */
  positionText: z.string().min(1),
  points: decimalString,
  grid: integerString,
  laps: integerString,
  status: z.string().min(1),
  Time: z.object({ time: timeText }).optional(),
  Driver: driverSchema,
  Constructor: constructorSchema,
});

export type JolpicaRaceResultRow = z.output<typeof raceResultRowSchema>;

/** One driver in a qualifying. Eliminated drivers have no `Q2` or `Q3`. */
const qualifyingResultRowSchema = z.object({
  position: integerString.pipe(z.number().positive()),
  Q1: timeText,
  Q2: timeText,
  Q3: timeText,
  Driver: driverSchema,
  Constructor: constructorSchema,
});

export type JolpicaQualifyingResultRow = z.output<typeof qualifyingResultRowSchema>;

/**
 * The result of one session as a list of its rows. `Races` has one race, or none while there is no
 * result; `total` counts the rows.
 */
const sessionResultSchema = <Row>(raceSchema: z.ZodType<readonly Row[]>) =>
  z
    .object({
      MRData: z.object({
        total: integerString,
        RaceTable: z.object({ Races: z.array(raceSchema).max(1) }),
      }),
    })
    .transform(({ MRData }) => ({
      total: MRData.total,
      rows: MRData.RaceTable.Races.flatMap((rows) => rows),
    }))
    .refine(({ total, rows }) => total <= rows.length, {
      error: 'result is cut off by pagination',
    })
    .transform(({ rows }) => rows);

/** `GET /{season}/{round}/results/` (DATA-SOURCES.md §3). */
export const raceResultSchema = sessionResultSchema(
  z.object({ Results: z.array(raceResultRowSchema) }).transform(({ Results }) => Results),
);

/** `GET /{season}/{round}/sprint/` (DATA-SOURCES.md §3). */
export const sprintResultSchema = sessionResultSchema(
  z
    .object({ SprintResults: z.array(raceResultRowSchema) })
    .transform(({ SprintResults }) => SprintResults),
);

/** `GET /{season}/{round}/qualifying/` (DATA-SOURCES.md §3). */
export const qualifyingResultSchema = sessionResultSchema(
  z
    .object({ QualifyingResults: z.array(qualifyingResultRowSchema) })
    .transform(({ QualifyingResults }) => QualifyingResults),
);

/** Jolpica lists some reserve drivers with an id and a name only (7 of 36 in 2025). */
const seasonDriverSchema = driverSchema.extend({ nationality: z.string().min(1).optional() });

/** `GET /{season}/drivers/` (DATA-SOURCES.md §3). */
export const seasonDriversSchema = z
  .object({
    MRData: z.object({
      total: integerString,
      DriverTable: z.object({ Drivers: z.array(seasonDriverSchema) }),
    }),
  })
  .refine(({ MRData }) => MRData.total <= MRData.DriverTable.Drivers.length, {
    error: 'drivers are cut off by pagination',
  });

export type JolpicaSeasonDrivers = z.output<typeof seasonDriversSchema>;

/** `GET /{season}/constructors/` (DATA-SOURCES.md §3). */
export const seasonConstructorsSchema = z
  .object({
    MRData: z.object({
      total: integerString,
      ConstructorTable: z.object({ Constructors: z.array(constructorSchema) }),
    }),
  })
  .refine(({ MRData }) => MRData.total <= MRData.ConstructorTable.Constructors.length, {
    error: 'constructors are cut off by pagination',
  });

export type JolpicaSeasonConstructors = z.output<typeof seasonConstructorsSchema>;
