import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { f1Circuit, f1Constructor, f1Driver, f1Session, f1SessionResult, f1Weekend } from './f1.ts';
import { competition, sportEvent } from './sports.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

type NewCircuit = typeof f1Circuit.$inferInsert;
type NewWeekend = typeof f1Weekend.$inferInsert;
type NewSession = typeof f1Session.$inferInsert;
type NewDriver = typeof f1Driver.$inferInsert;
type NewConstructor = typeof f1Constructor.$inferInsert;
type NewSessionResult = typeof f1SessionResult.$inferInsert;

let counter = 0;
/** A distinct number per call, so only the constraint under test can fail. */
const nextNumber = () => {
  counter += 1;
  return counter;
};

const uniqueId = (prefix: string) => `${prefix}_${String(nextNumber())}`;

const RACE_START = new Date('2026-12-06T13:00:00Z');
const RACE_END = new Date('2026-12-06T15:00:00Z');

/** Returns the only row of an insert. */
const single = <Row>(rows: readonly Row[]): Row => {
  const [row] = rows;
  if (row === undefined) throw new Error('Insert returned no row');
  return row;
};

const formulaOne = single(
  await db
    .insert(competition)
    .values({
      sport: 'f1',
      provider: 'jolpica',
      externalId: 'f1',
      code: 'F1',
      name: 'Formula 1',
      followed: true,
    })
    .returning(),
);

const newCircuit = (overrides: Partial<NewCircuit> = {}): NewCircuit => ({
  jolpicaCircuitId: uniqueId('circuit'),
  name: 'Test Circuit',
  locality: 'Test Town',
  country: 'Testland',
  latitude: 24.4672,
  longitude: 54.6031,
  wikiUrl: 'https://en.wikipedia.org/wiki/Test_Circuit',
  ...overrides,
});

const insertCircuit = async (overrides: Partial<NewCircuit> = {}) =>
  single(await db.insert(f1Circuit).values(newCircuit(overrides)).returning());

const circuit = await insertCircuit();

const newWeekend = (overrides: Partial<NewWeekend> = {}): NewWeekend => ({
  season: 2026,
  round: nextNumber(),
  name: 'Test Grand Prix',
  circuitId: circuit.id,
  isSprint: false,
  ...overrides,
});

const insertWeekend = async (overrides: Partial<NewWeekend> = {}) =>
  single(await db.insert(f1Weekend).values(newWeekend(overrides)).returning());

const insertEvent = async () =>
  single(
    await db
      .insert(sportEvent)
      .values({
        kind: 'f1_session',
        sport: 'f1',
        competitionId: formulaOne.id,
        provider: 'jolpica',
        externalId: uniqueId('session'),
        startsAt: RACE_START,
        endsAt: RACE_END,
        status: 'scheduled',
        isFollowed: true,
      })
      .returning(),
  );

/** Inserts a race of a new weekend; every session gets its own event. */
const insertSession = async (overrides: Partial<NewSession> = {}) => {
  const { id: eventId } = await insertEvent();
  const weekendId = overrides.weekendId ?? (await insertWeekend()).id;
  return single(
    await db
      .insert(f1Session)
      .values({ eventId, sessionType: 'race', ...overrides, weekendId })
      .returning(),
  );
};

const newDriver = (overrides: Partial<NewDriver> = {}): NewDriver => ({
  jolpicaDriverId: uniqueId('driver'),
  givenName: 'Test',
  familyName: 'Driver',
  nationality: 'Testlandic',
  ...overrides,
});

const insertDriver = async (overrides: Partial<NewDriver> = {}) =>
  single(await db.insert(f1Driver).values(newDriver(overrides)).returning());

const newConstructor = (overrides: Partial<NewConstructor> = {}): NewConstructor => ({
  jolpicaConstructorId: uniqueId('constructor'),
  name: 'Test Racing',
  nationality: 'Testlandic',
  ...overrides,
});

const insertConstructor = async (overrides: Partial<NewConstructor> = {}) =>
  single(await db.insert(f1Constructor).values(newConstructor(overrides)).returning());

/** A result row with its own session, driver and constructor unless given. */
const newResult = async (overrides: Partial<NewSessionResult> = {}): Promise<NewSessionResult> => ({
  sessionEventId: overrides.sessionEventId ?? (await insertSession()).eventId,
  driverId: overrides.driverId ?? (await insertDriver()).id,
  constructorId: overrides.constructorId ?? (await insertConstructor()).id,
  position: 1,
  points: 25,
  status: 'Finished',
  ...overrides,
});

const insertResult = async (overrides: Partial<NewSessionResult> = {}) =>
  single(
    await db
      .insert(f1SessionResult)
      .values(await newResult(overrides))
      .returning(),
  );

describe('f1_circuit', () => {
  it('stores coordinates and length as numbers', async () => {
    const values = newCircuit({ latitude: -37.8497, longitude: 144.968, lengthKm: 5.278 });

    expect(await insertCircuit(values)).toMatchObject(values);
  });

  it('has no length until it is curated', async () => {
    expect((await insertCircuit()).lengthKm).toBeNull();
  });

  it('keeps one circuit per Jolpica id', async () => {
    await expectViolation(
      insertCircuit({ jolpicaCircuitId: circuit.jolpicaCircuitId }),
      'f1_circuit_jolpica_circuit_id_unique',
    );
  });

  it.each<[string, Partial<NewCircuit>, string]>([
    ['a latitude below -90', { latitude: -90.00001 }, 'latitude_check'],
    ['a latitude above 90', { latitude: 90.00001 }, 'latitude_check'],
    ['a longitude below -180', { longitude: -180.00001 }, 'longitude_check'],
    ['a longitude above 180', { longitude: 180.00001 }, 'longitude_check'],
    ['a zero length', { lengthKm: 0 }, 'length_km_check'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    await expectViolation(insertCircuit(overrides), `f1_circuit_${constraint}`);
  });
});

describe('f1_weekend', () => {
  it('keeps one weekend per season and round', async () => {
    const { round } = await insertWeekend();
    const nextSeason = await insertWeekend({ season: 2027, round });

    expect(nextSeason).toMatchObject({ season: 2027, round });
    await expectViolation(insertWeekend({ round }), 'f1_weekend_season_round_unique');
  });

  it('keeps a circuit that still has weekends', async () => {
    const { id } = await insertCircuit();
    await insertWeekend({ circuitId: id });

    await expectViolation(
      db.delete(f1Circuit).where(eq(f1Circuit.id, id)),
      'f1_weekend_circuit_id_f1_circuit_id_fk',
    );
  });
});

describe('f1_session', () => {
  it('is not matched to an OpenF1 session at first', async () => {
    expect((await insertSession()).openf1SessionKey).toBeNull();
  });

  it('keeps one session of each type per weekend', async () => {
    const { id: weekendId } = await insertWeekend();
    await insertSession({ weekendId, sessionType: 'qualifying' });
    await insertSession({ weekendId, sessionType: 'race' });

    await expectViolation(
      insertSession({ weekendId, sessionType: 'race' }),
      'f1_session_weekend_id_session_type_unique',
    );
  });

  it.each([
    ['event', sportEvent, sportEvent.id, 'eventId'],
    ['weekend', f1Weekend, f1Weekend.id, 'weekendId'],
  ] as const)(
    'is deleted with its %s, together with its results',
    async (_case, table, id, key) => {
      const session = await insertSession();
      await insertResult({ sessionEventId: session.eventId });

      await db.delete(table).where(eq(id, session[key]));

      const sessions = await db
        .select()
        .from(f1Session)
        .where(eq(f1Session.eventId, session.eventId));
      const results = await db
        .select()
        .from(f1SessionResult)
        .where(eq(f1SessionResult.sessionEventId, session.eventId));
      expect({ sessions, results }).toEqual({ sessions: [], results: [] });
    },
  );
});

describe('f1_driver', () => {
  it('may have no code and no permanent number', async () => {
    expect(await insertDriver()).toMatchObject({ code: null, permanentNumber: null });
  });

  it('keeps one driver per Jolpica id', async () => {
    const { jolpicaDriverId } = await insertDriver({ code: 'TST', permanentNumber: 99 });

    await expectViolation(insertDriver({ jolpicaDriverId }), 'f1_driver_jolpica_driver_id_unique');
  });
});

describe('f1_constructor', () => {
  it('keeps one constructor per Jolpica id', async () => {
    const { jolpicaConstructorId } = await insertConstructor();

    await expectViolation(
      insertConstructor({ jolpicaConstructorId }),
      'f1_constructor_jolpica_constructor_id_unique',
    );
  });
});

describe('f1_session_result', () => {
  it('stores a race result', async () => {
    const values = await newResult({ grid: 3, points: 12.5, laps: 58, timeText: '+5.123' });

    expect(await insertResult(values)).toEqual({ ...values, q1: null, q2: null, q3: null });
  });

  it('stores a qualifying result without grid, laps and time', async () => {
    const values = await newResult({ position: 12, points: 0, q1: '1:23.456', q2: '1:22.987' });

    expect(await insertResult(values)).toEqual({
      ...values,
      grid: null,
      laps: null,
      timeText: null,
      q3: null,
    });
  });

  it('keeps one row per driver and session', async () => {
    const { sessionEventId, driverId } = await insertResult();

    await expectViolation(
      insertResult({ sessionEventId, driverId, position: 2 }),
      'f1_session_result_pkey',
    );
  });

  it('gives each position to one driver and allows any number of unclassified drivers', async () => {
    const { eventId: sessionEventId } = await insertSession();
    await insertResult({ sessionEventId, position: 1 });
    await insertResult({ sessionEventId, position: null, points: 0, status: 'Retired' });
    await insertResult({ sessionEventId, position: null, points: 0, status: 'Retired' });

    await expectViolation(
      insertResult({ sessionEventId, position: 1 }),
      'f1_session_result_position_unique',
    );
  });

  it.each<[string, Partial<NewSessionResult>, string]>([
    ['position zero', { position: 0 }, 'position_check'],
    ['negative points', { points: -1 }, 'points_check'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    await expectViolation(insertResult(overrides), `f1_session_result_${constraint}`);
  });

  it('keeps a driver and a constructor that still have results', async () => {
    const { driverId, constructorId } = await insertResult();

    await expectViolation(
      db.delete(f1Driver).where(eq(f1Driver.id, driverId)),
      'f1_session_result_driver_id_f1_driver_id_fk',
    );
    await expectViolation(
      db.delete(f1Constructor).where(eq(f1Constructor.id, constructorId)),
      'f1_session_result_constructor_id_f1_constructor_id_fk',
    );
  });
});
