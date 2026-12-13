import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.ts';

export type DatabaseOptions = {
  readonly url: string;
  /** Pool size; keep small (Postgres `max_connections=30`, pg-boss uses its own). */
  readonly maxConnections: number;
  /**
   * Errors of idle pooled clients (e.g. the server restarted). pg emits them as an `error` event,
   * which would crash the process if nobody listened.
   */
  readonly onPoolError: (error: Error) => void;
};

/** Creates the connection pool and the typed Drizzle client (snake_case columns in SQL). */
export const createDatabase = ({ url, maxConnections, onPoolError }: DatabaseOptions) => {
  const pool = new pg.Pool({ connectionString: url, max: maxConnections });
  pool.on('error', onPoolError);
  const connected = new Set<pg.PoolClient>();
  pool.on('connect', (client) => {
    connected.add(client);
    client.once('end', () => connected.delete(client));
  });
  const db = drizzle({ client: pool, schema, casing: 'snake_case' });
  /**
   * `pool.end()` resolves while its clients are still disconnecting; waiting for each client's
   * `end` keeps a server-side termination right after `close()` (e.g. `DROP DATABASE … WITH
   * (FORCE)`) from reaching `onPoolError`.
   */
  const close = async (): Promise<void> => {
    const disconnected = [...connected].map(
      (client) => new Promise<void>((resolve) => client.once('end', resolve)),
    );
    await pool.end();
    await Promise.all(disconnected);
  };
  return { db, pool, close };
};

export type DatabaseHandle = ReturnType<typeof createDatabase>;
export type Database = DatabaseHandle['db'];
/** The client inside `db.transaction(…)`, for writes that must join a caller's transaction. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
