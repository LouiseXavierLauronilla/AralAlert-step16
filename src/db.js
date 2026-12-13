// The one place that opens database connections. Everything else receives a pool.
//
// Neon puts the server to sleep when idle and may close idle connections, so the
// pool logs such errors instead of crashing the process, and new connections
// are made on demand.

import pg from 'pg';

// Numbers and dates come back as plain JavaScript values instead of strings.
pg.types.setTypeParser(1700, (value) => Number(value)); // numeric
pg.types.setTypeParser(20, (value) => Number(value)); // bigint, such as count(*)
pg.types.setTypeParser(1082, (value) => value); // date stays 'YYYY-MM-DD'

// `schema` is only for tests: every connection is pointed at that schema.
export function createPool(connectionString, { schema, max = 5 } = {}) {
  const pool = new pg.Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 20_000,
  });
  pool.on('error', (err) => console.error('Database connection error:', err.message));
  if (schema) {
    pool.on('connect', (client) => {
      client.query(`SET search_path TO ${pg.escapeIdentifier(schema)}`);
    });
  }
  return pool;
}

// Runs fn(client) inside BEGIN ... COMMIT; rolls back if fn throws.
export async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
