// Helpers for tests that need a real PostgreSQL database.
//
// Set TEST_DATABASE_URL (in .env or the environment). Tests work only inside the
// schema "aralalert_test", which is dropped and rebuilt, so nothing in "public"
// is ever touched. For Neon, use the direct (non-pooled) connection string.

import pg from 'pg';
import { createPool } from '../../src/db.js';
import { migrate } from '../../src/migrate.js';

export const TEST_SCHEMA = 'aralalert_test';
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;
export const hasTestDb = Boolean(testDatabaseUrl);

if (!hasTestDb) {
  console.warn('TEST_DATABASE_URL is not set: database tests are skipped.');
}

export async function createTestPool({ migrateUp = true } = {}) {
  const admin = new pg.Pool({ connectionString: testDatabaseUrl, max: 1 });
  try {
    await admin.query(`DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE`);
    await admin.query(`CREATE SCHEMA ${TEST_SCHEMA}`);
  } finally {
    await admin.end();
  }
  const pool = createPool(testDatabaseUrl, { schema: TEST_SCHEMA });
  if (migrateUp) await migrate(pool);
  return pool;
}

// Empties every table (except the migration record) and restarts the id counters.
export async function resetData(pool) {
  const { rows } = await pool.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = $1 AND tablename <> 'schema_migrations'`,
    [TEST_SCHEMA],
  );
  if (rows.length === 0) return;
  const names = rows.map((r) => `"${r.tablename}"`).join(', ');
  await pool.query(`TRUNCATE ${names} RESTART IDENTITY CASCADE`);
}
