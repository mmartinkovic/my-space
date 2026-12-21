import { sql } from 'drizzle-orm';
import { boolean, check, pgTable, smallint, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { coordinate, primaryId } from './columns.ts';

/** A place the weather is shown for. Personal data: added in the app, never seeded. */
export const weatherLocation = pgTable(
  'weather_location',
  {
    id: primaryId(),
    name: text().notNull().unique('weather_location_name_unique'),
    latitude: coordinate().notNull(),
    longitude: coordinate().notNull(),
    sortOrder: smallint().notNull().unique('weather_location_sort_order_unique'),
    /** Shown first and always in the morning brief. */
    isPrimary: boolean().notNull().default(false),
    /** Whether a location that is not primary is in the morning brief as well. */
    showInBrief: boolean().notNull().default(false),
  },
  (table) => [
    check('weather_location_latitude_check', sql`${table.latitude} BETWEEN -90 AND 90`),
    check('weather_location_longitude_check', sql`${table.longitude} BETWEEN -180 AND 180`),
    // At most one primary; that there is one while any location exists is up to the service.
    uniqueIndex('weather_location_is_primary_unique')
      .on(table.isPrimary)
      .where(sql`${table.isPrimary}`),
  ],
);
