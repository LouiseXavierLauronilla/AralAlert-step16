import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../src/migrate.js';
import { createTestPool, hasTestDb } from '../helpers/db.js';

function makeDir(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'aralalert-mig-'));
  for (const [name, sql] of Object.entries(files)) writeFileSync(path.join(dir, name), sql);
  return dir;
}

describe.skipIf(!hasTestDb)('migrate', () => {
  let pool;

  beforeAll(async () => {
    pool = await createTestPool({ migrateUp: false });
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query('DROP TABLE IF EXISTS a, b, schema_migrations CASCADE');
  });

  it('applies the files in name order and records them', async () => {
    const dir = makeDir({
      '0002_b.sql': 'CREATE TABLE b (id int, a_id int REFERENCES a(id));',
      '0001_a.sql': 'CREATE TABLE a (id int PRIMARY KEY);',
    });
    const result = await migrate(pool, dir);
    expect(result.applied).toEqual(['0001_a.sql', '0002_b.sql']);
    const { rows } = await pool.query('SELECT name FROM schema_migrations ORDER BY name');
    expect(rows.map((r) => r.name)).toEqual(['0001_a.sql', '0002_b.sql']);
  });

  it('applies nothing the second time', async () => {
    const dir = makeDir({ '0001_a.sql': 'CREATE TABLE a (id int);' });
    await migrate(pool, dir);
    expect((await migrate(pool, dir)).applied).toEqual([]);
  });

  it('applies only the new files when one is added later', async () => {
    const dir = makeDir({ '0001_a.sql': 'CREATE TABLE a (id int);' });
    await migrate(pool, dir);
    writeFileSync(path.join(dir, '0002_b.sql'), 'CREATE TABLE b (id int);');
    expect((await migrate(pool, dir)).applied).toEqual(['0002_b.sql']);
  });

  it('ignores files that do not follow the 0001_name.sql pattern', async () => {
    const dir = makeDir({ '0001_a.sql': 'CREATE TABLE a (id int);', 'notes.txt': 'hello' });
    expect((await migrate(pool, dir)).applied).toEqual(['0001_a.sql']);
  });

  it('rolls back a failing file completely, names it, and keeps the earlier ones', async () => {
    const dir = makeDir({
      '0001_a.sql': 'CREATE TABLE a (id int);',
      '0002_b.sql': 'CREATE TABLE b (id int); SELECT nope FROM nowhere;',
    });
    await expect(migrate(pool, dir)).rejects.toThrow(/0002_b\.sql/);
    const { rows } = await pool.query('SELECT name FROM schema_migrations');
    expect(rows.map((r) => r.name)).toEqual(['0001_a.sql']);
    const b = await pool.query(`SELECT to_regclass('b') AS t`);
    expect(b.rows[0].t).toBeNull();
  });

  it('refuses to continue when an applied file was edited afterwards', async () => {
    const dir = makeDir({ '0001_a.sql': 'CREATE TABLE a (id int);' });
    await migrate(pool, dir);
    writeFileSync(path.join(dir, '0001_a.sql'), 'CREATE TABLE a (id int, extra int);');
    await expect(migrate(pool, dir)).rejects.toThrow(/0001_a\.sql.*changed/);
  });

  it('is safe when two runs start at the same time', async () => {
    const dir = makeDir({ '0001_a.sql': 'CREATE TABLE a (id int);' });
    const [one, two] = await Promise.all([migrate(pool, dir), migrate(pool, dir)]);
    expect(one.applied.length + two.applied.length).toBe(1);
  });
});
