import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../test/db.ts';
import { createDatabase } from './client.ts';

const database = await createTestDatabase();

afterAll(async () => {
  await database.drop();
});

describe('createDatabase', () => {
  it('closes only after every pooled connection is disconnected', async () => {
    const handle = createDatabase({
      url: database.url,
      maxConnections: 3,
      onPoolError: (error) => {
        throw error;
      },
    });
    const disconnected: boolean[] = [];
    handle.pool.on('connect', (client) => {
      const index = disconnected.push(false) - 1;
      client.once('end', () => {
        disconnected[index] = true;
      });
    });
    // Three concurrent queries make the pool open three connections.
    await Promise.all([1, 2, 3].map(() => handle.pool.query('select pg_sleep(0.05)')));

    await handle.close();

    expect(disconnected).toEqual([true, true, true]);
  });
});
