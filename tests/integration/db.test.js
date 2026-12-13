import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db.js';
import { TEST_SCHEMA, createTestPool, hasTestDb } from '../helpers/db.js';

describe.skipIf(!hasTestDb)('database pool', () => {
  let pool;
  beforeAll(async () => {
    pool = await createTestPool({ migrateUp: false });
    await pool.query('CREATE TABLE t (n numeric(5,2), c int, d date)');
    await pool.query(`INSERT INTO t VALUES (92.5, 7, '2026-12-25')`);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('works inside the test schema only', async () => {
    const { rows } = await pool.query('SHOW search_path');
    expect(rows[0].search_path).toContain(TEST_SCHEMA);
  });

  it('returns numeric columns as JavaScript numbers', async () => {
    const { rows } = await pool.query('SELECT n FROM t');
    expect(rows[0].n).toBe(92.5);
  });

  it('returns counts as numbers, not strings', async () => {
    const { rows } = await pool.query('SELECT count(*) AS total FROM t');
    expect(rows[0].total).toBe(1);
  });

  it('returns a date column as plain YYYY-MM-DD text, with no time zone shift', async () => {
    const { rows } = await pool.query('SELECT d FROM t');
    expect(rows[0].d).toBe('2026-12-25');
  });

  it('commits a transaction when the function finishes', async () => {
    await withTransaction(pool, (client) => client.query('INSERT INTO t (c) VALUES (1)'));
    const { rows } = await pool.query('SELECT count(*) AS total FROM t WHERE c = 1');
    expect(rows[0].total).toBe(1);
  });

  it('rolls a transaction back when the function throws, and passes the error on', async () => {
    await expect(
      withTransaction(pool, async (client) => {
        await client.query('INSERT INTO t (c) VALUES (2)');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const { rows } = await pool.query('SELECT count(*) AS total FROM t WHERE c = 2');
    expect(rows[0].total).toBe(0);
  });
});
