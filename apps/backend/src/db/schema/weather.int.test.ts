import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { weatherLocation } from './weather.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

type NewLocation = typeof weatherLocation.$inferInsert;

const berlin = {
  name: 'Berlin',
  latitude: 52.52,
  longitude: 13.405,
  sortOrder: 0,
} satisfies NewLocation;
const reykjavik = {
  name: 'Reykjavík',
  latitude: 64.14661,
  longitude: -21.94262,
  sortOrder: 1,
} satisfies NewLocation;

describe('weather_location', () => {
  it('is not seeded', async () => {
    expect(await db.select().from(weatherLocation)).toEqual([]);
  });

  describe('with stored locations', () => {
    beforeEach(async () => {
      await db.delete(weatherLocation);
    });

    it('stores coordinates as numbers, by default neither primary nor in the brief', async () => {
      const [row] = await db.insert(weatherLocation).values(reykjavik).returning();

      expect(row).toMatchObject({ ...reykjavik, isPrimary: false, showInBrief: false });
      expect(row?.id).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('accepts one primary location next to others that are not', async () => {
      await db
        .insert(weatherLocation)
        .values([
          { ...berlin, isPrimary: true },
          reykjavik,
          { ...reykjavik, name: 'Paris', sortOrder: 2 },
        ]);

      expect(await db.$count(weatherLocation)).toBe(3);
    });

    it('rejects a second primary location, inserted or updated', async () => {
      await db.insert(weatherLocation).values([{ ...berlin, isPrimary: true }, reykjavik]);

      await expectViolation(
        db
          .insert(weatherLocation)
          .values({ ...berlin, name: 'Paris', sortOrder: 2, isPrimary: true }),
        'weather_location_is_primary_unique',
      );
      await expectViolation(
        db
          .update(weatherLocation)
          .set({ isPrimary: true })
          .where(eq(weatherLocation.name, reykjavik.name)),
        'weather_location_is_primary_unique',
      );
    });

    it.each<[string, Partial<NewLocation>, string]>([
      ['a used name', { name: berlin.name }, 'name_unique'],
      ['a used position', { sortOrder: berlin.sortOrder }, 'sort_order_unique'],
      ['a latitude over 90', { latitude: 90.00001 }, 'latitude_check'],
      ['a latitude under -90', { latitude: -90.00001 }, 'latitude_check'],
      ['a longitude over 180', { longitude: 180.00001 }, 'longitude_check'],
      ['a longitude under -180', { longitude: -180.00001 }, 'longitude_check'],
    ])('rejects %s', async (_case, overrides, constraint) => {
      await db.insert(weatherLocation).values(berlin);

      await expectViolation(
        db.insert(weatherLocation).values({ ...reykjavik, ...overrides }),
        `weather_location_${constraint}`,
      );
    });
  });
});
