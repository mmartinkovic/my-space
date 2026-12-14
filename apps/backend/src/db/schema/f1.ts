import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { primaryId } from './columns.ts';
import { f1SessionTypeEnum } from './enums.ts';
import { sportEvent } from './sports.ts';

/** Degrees with 5 decimals (about 1 m). */
const coordinate = () => numeric({ precision: 8, scale: 5, mode: 'number' });

/** A race track. Jolpica provides everything except the curated length. */
export const f1Circuit = pgTable(
  'f1_circuit',
  {
    id: primaryId(),
    jolpicaCircuitId: text().notNull().unique('f1_circuit_jolpica_circuit_id_unique'),
    name: text().notNull(),
    locality: text().notNull(),
    country: text().notNull(),
    latitude: coordinate().notNull(),
    longitude: coordinate().notNull(),
    /** NULL = not curated; the UI hides the length. */
    lengthKm: numeric({ precision: 5, scale: 3, mode: 'number' }),
    wikiUrl: text().notNull(),
  },
  (table) => [
    check('f1_circuit_latitude_check', sql`${table.latitude} BETWEEN -90 AND 90`),
    check('f1_circuit_longitude_check', sql`${table.longitude} BETWEEN -180 AND 180`),
    check('f1_circuit_length_km_check', sql`${table.lengthKm} > 0`),
  ],
);

/** One round of a season; its sessions are `f1_session` rows. */
export const f1Weekend = pgTable(
  'f1_weekend',
  {
    id: primaryId(),
    season: smallint().notNull(),
    round: smallint().notNull(),
    name: text().notNull(),
    circuitId: uuid()
      .notNull()
      .references(() => f1Circuit.id, { onDelete: 'restrict' }),
    isSprint: boolean().notNull(),
  },
  (table) => [
    unique('f1_weekend_season_round_unique').on(table.season, table.round),
    index('f1_weekend_circuit_id_idx').on(table.circuitId),
  ],
);

/** F1 details of a `sport_event` (1:1). Start, end and status live on the event. */
export const f1Session = pgTable(
  'f1_session',
  {
    eventId: uuid()
      .primaryKey()
      .references(() => sportEvent.id, { onDelete: 'cascade' }),
    weekendId: uuid()
      .notNull()
      .references(() => f1Weekend.id, { onDelete: 'cascade' }),
    sessionType: f1SessionTypeEnum().notNull(),
    /** NULL until the session is matched to an OpenF1 session. */
    openf1SessionKey: integer(),
  },
  (table) => [
    // Also serves as the index of the `weekend_id` foreign key.
    unique('f1_session_weekend_id_session_type_unique').on(table.weekendId, table.sessionType),
  ],
);

export const f1Driver = pgTable('f1_driver', {
  id: primaryId(),
  jolpicaDriverId: text().notNull().unique('f1_driver_jolpica_driver_id_unique'),
  /** Three letters, e.g. `VER`; NULL = the source has none. */
  code: char({ length: 3 }),
  /** NULL = the source has none. */
  permanentNumber: smallint(),
  givenName: text().notNull(),
  familyName: text().notNull(),
  nationality: text().notNull(),
});

export const f1Constructor = pgTable('f1_constructor', {
  id: primaryId(),
  jolpicaConstructorId: text().notNull().unique('f1_constructor_jolpica_constructor_id_unique'),
  name: text().notNull(),
  nationality: text().notNull(),
});

/**
 * One driver's row in the classification of a session. It is a result: every read goes through the
 * spoiler rule.
 */
export const f1SessionResult = pgTable(
  'f1_session_result',
  {
    sessionEventId: uuid()
      .notNull()
      .references(() => f1Session.eventId, { onDelete: 'cascade' }),
    driverId: uuid()
      .notNull()
      .references(() => f1Driver.id, { onDelete: 'restrict' }),
    /** The team at the time of the session: drivers can change teams mid-season. */
    constructorId: uuid()
      .notNull()
      .references(() => f1Constructor.id, { onDelete: 'restrict' }),
    /** NULL = not classified. */
    position: smallint(),
    /** NULL = no starting grid known for the session. */
    grid: smallint(),
    /** 0 in sessions that award no points. */
    points: numeric({ precision: 4, scale: 1, mode: 'number' }).notNull(),
    status: text().notNull(),
    /** NULL = the source reports no lap count. */
    laps: smallint(),
    /** Time or gap to the winner as shown to the user; NULL = none. */
    timeText: text(),
    /** Best lap in each qualifying segment; NULL = no time or not a qualifying session. */
    q1: text(),
    q2: text(),
    q3: text(),
  },
  (table) => [
    primaryKey({
      name: 'f1_session_result_pkey',
      columns: [table.sessionEventId, table.driverId],
    }),
    uniqueIndex('f1_session_result_position_unique')
      .on(table.sessionEventId, table.position)
      .where(sql`${table.position} IS NOT NULL`),
    check('f1_session_result_position_check', sql`${table.position} > 0`),
    check('f1_session_result_points_check', sql`${table.points} >= 0`),
    index('f1_session_result_driver_id_idx').on(table.driverId),
    index('f1_session_result_constructor_id_idx').on(table.constructorId),
  ],
);
