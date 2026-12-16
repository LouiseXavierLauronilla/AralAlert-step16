import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seed } from '../../src/seed.js';
import {
  TEST_SCHEMA,
  createTestPool,
  hasTestDb,
  resetData,
  testDatabaseUrl,
} from '../helpers/db.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/seed.js', import.meta.url));
const ADMIN_PASSWORD = 'cli admin starting pw';
const DEMO_PASSWORD = 'cli demo starting pw';

function runSeed(env, args = []) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    env: { PATH: process.env.PATH, BCRYPT_COST: '4', ...env },
    encoding: 'utf8',
    timeout: 120_000,
  });
}

describe('npm run seed without a database', () => {
  it('stops with a clear message when DATABASE_URL is missing', () => {
    const result = runSeed({});
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('DATABASE_URL');
  });
});

describe.skipIf(!hasTestDb)('npm run seed against PostgreSQL', () => {
  let pool;
  // Points the command at the test schema only, so "public" is never touched.
  const url = hasTestDb
    ? `${testDatabaseUrl}${testDatabaseUrl.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${TEST_SCHEMA}`)}`
    : '';
  const env = { DATABASE_URL: url, ADMIN_INITIAL_PASSWORD: ADMIN_PASSWORD, DEMO_PASSWORD };

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
  });

  it('refuses a weak admin password without echoing it', async () => {
    const result = runSeed({ ...env, ADMIN_INITIAL_PASSWORD: 'weakpw' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('ADMIN_INITIAL_PASSWORD');
    expect(result.stdout + result.stderr).not.toContain('weakpw');
    expect((await pool.query('SELECT count(*) AS n FROM users')).rows[0].n).toBe(0);
  });

  it('seeds, lists what it made, and never prints a password', async () => {
    const result = runSeed(env);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/admin account:\s+created/);
    expect(result.stdout).toMatch(/students:\s+80 created/);
    expect(result.stdout).toMatch(/model:\s+version 2 created/);
    expect(result.stdout).toContain('admin@aralalert.test');
    expect(result.stdout + result.stderr).not.toContain(ADMIN_PASSWORD);
    expect(result.stdout + result.stderr).not.toContain(DEMO_PASSWORD);
    expect((await pool.query('SELECT count(*) AS n FROM students')).rows[0].n).toBe(80);
  });

  it('says so when it switches an older active model to the new one', async () => {
    const v1 = fileURLToPath(new URL('../../models/model-v1.json', import.meta.url));
    await seed(pool, {
      adminPassword: ADMIN_PASSWORD,
      demoPassword: DEMO_PASSWORD,
      bcryptCost: 4,
      modelPath: v1,
    });
    const result = runSeed(env);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/model:\s+version 2 created/);
    expect(result.stdout).toMatch(/active model:\s+now version 2 \(was version 1\)/);
    expect(result.stdout).toMatch(/predictions:\s+80 scored/);
  });

  it('says there is nothing new the second time', () => {
    expect(runSeed(env).status).toBe(0);
    const again = runSeed(env);
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toMatch(/admin account:\s+already there/);
    expect(again.stdout).toMatch(/students:\s+0 created/);
  });

  it('sets your own demo password on the existing demo accounts with --reset-demo-passwords', async () => {
    expect(runSeed(env).status).toBe(0);
    const before = await pool.query(
      `SELECT password_hash FROM users WHERE email = 'adviser@aralalert.test'`,
    );

    const own = 'cli my own demo password';
    const result = runSeed({ ...env, DEMO_PASSWORD: own }, ['--reset-demo-passwords']);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/demo passwords:\s+reset for 3 accounts/);
    expect(result.stdout).not.toContain(own);
    const after = await pool.query(
      `SELECT password_hash FROM users WHERE email = 'adviser@aralalert.test'`,
    );
    expect(after.rows[0].password_hash).not.toBe(before.rows[0].password_hash);
  });

  it('says so when --reset-demo-passwords is combined with --no-demo', async () => {
    const result = runSeed(env, ['--no-demo', '--reset-demo-passwords']);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/--reset-demo-passwords cannot be used with --no-demo/);
  });

  it('leaves out the demo accounts and students with --no-demo', async () => {
    const result = runSeed(env, ['--no-demo']);
    expect(result.status, result.stderr).toBe(0);
    expect((await pool.query('SELECT count(*) AS n FROM users')).rows[0].n).toBe(1);
    expect((await pool.query('SELECT count(*) AS n FROM students')).rows[0].n).toBe(0);
  });
});
