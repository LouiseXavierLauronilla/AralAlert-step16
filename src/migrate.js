// Applies the SQL files in db/migrations, in name order, once each.
//
// Every file runs in its own transaction, so a broken file leaves nothing
// half-done. A file that was already applied must not change afterwards: its
// checksum is stored, and a changed file stops the run (write a new file instead).
// A PostgreSQL advisory lock makes two runs at the same time safe.

import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR } from './paths.js';

export const MIGRATIONS_DIR = path.join(ROOT_DIR, 'db', 'migrations');
const FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/;
const LOCK_ID = 7_302_026; // any number, as long as only migrations use it

export async function migrate(pool, dir = MIGRATIONS_DIR) {
  const files = (await readdir(dir)).filter((f) => FILE_PATTERN.test(f)).sort();
  const client = await pool.connect();
  const applied = [];

  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);

    for (const file of files) {
      const sql = await readFile(path.join(dir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');

      await client.query('BEGIN');
      try {
        await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_ID]);
        const { rows } = await client.query(
          'SELECT checksum FROM schema_migrations WHERE name = $1',
          [file],
        );
        if (rows.length > 0) {
          await client.query('COMMIT');
          if (rows[0].checksum !== checksum) {
            throw new Error(
              `Migration ${file} was changed after it was applied. Put the change in a new file.`,
            );
          }
          continue;
        }
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [
          file,
          checksum,
        ]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        if (err.message.startsWith('Migration ')) throw err;
        throw new Error(`Migration ${file} failed: ${err.message}`, { cause: err });
      }
    }
  } finally {
    client.release();
  }
  return { applied, total: files.length };
}
