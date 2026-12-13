import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../../src/paths.js';
import { TEST_SCHEMA, createTestPool, hasTestDb, testDatabaseUrl } from '../helpers/db.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/migrate.js', import.meta.url));

// Runs the real command with only the variables we pass in (no .env, no inherited URL).
function runMigrate(env) {
  return spawnSync(process.execPath, [SCRIPT], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
    timeout: 60_000,
  });
}

describe('npm run db:migrate without a database', () => {
  it('stops with a clear message when DATABASE_URL is missing', () => {
    const result = runMigrate({});
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('DATABASE_URL');
  });

  it('exits with an error and never prints the password when the database is unreachable', () => {
    const result = runMigrate({
      DATABASE_URL: 'postgresql://someone:s3cretpw@127.0.0.1:1/nothing',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/could not|ECONNREFUSED|failed/i);
    expect(result.stdout + result.stderr).not.toContain('s3cretpw');
  });
});

describe.skipIf(!hasTestDb)('npm run db:migrate against PostgreSQL', () => {
  let pool;
  // Points the command at the test schema only, so "public" is never touched.
  const url = hasTestDb
    ? `${testDatabaseUrl}${testDatabaseUrl.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${TEST_SCHEMA}`)}`
    : '';

  beforeAll(async () => {
    pool = await createTestPool({ migrateUp: false });
  });
  afterAll(async () => {
    await pool.end();
  });

  it('applies the migrations once and says there is nothing to do the second time', async () => {
    const first = runMigrate({ DATABASE_URL: url });
    expect(first.status, first.stderr).toBe(0);
    const files = readdirSync(path.join(ROOT_DIR, 'db', 'migrations'))
      .filter((name) => name.endsWith('.sql'))
      .sort();
    expect(first.stdout).toMatch(
      new RegExp(`Applied ${files.length} of ${files.length} migration`),
    );

    const { rows } = await pool.query('SELECT name FROM schema_migrations');
    expect(rows.map((r) => r.name).sort()).toEqual(files);

    const second = runMigrate({ DATABASE_URL: url });
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toMatch(/No pending migrations/);
  });
});
