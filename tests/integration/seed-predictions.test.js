import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seed } from '../../src/seed.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';

const options = {
  adminPassword: 'admin starting password',
  demoPassword: 'demo starting password',
  bcryptCost: 4,
};

describe.skipIf(!hasTestDb)('seed: scored demo students', () => {
  let pool;

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
  });

  const predictions = async () =>
    (
      await pool.query(
        `SELECT p.*, s.first_name, s.last_name FROM predictions p JOIN students s ON s.id = p.student_id`,
      )
    ).rows;

  it('gives each of the 80 demo students one prediction from the active model', async () => {
    const summary = await seed(pool, options);
    expect(summary.predictions).toBe(80);
    const rows = await predictions();
    expect(rows).toHaveLength(80);
    const active = (await pool.query('SELECT id FROM model_versions WHERE is_active')).rows[0].id;
    expect(new Set(rows.map((r) => r.model_version_id))).toEqual(new Set([active]));
    for (const row of rows) {
      expect(['Excellent', 'Good', 'Average', 'At-Risk']).toContain(row.risk_level);
      expect(row.recommendations.length).toBeGreaterThanOrEqual(1);
      expect(row.top_factors.length).toBeLessThanOrEqual(3);
    }
  });

  it('does not add predictions when it runs again', async () => {
    await seed(pool, options);
    const second = await seed(pool, options);
    expect(second.predictions).toBe(0);
    expect(await predictions()).toHaveLength(80);
  });

  it('shows the demo student, Juan Dela Cruz, as At-Risk with reasons and a first step', async () => {
    await seed(pool, options);
    const juan = (await predictions()).find((r) => r.first_name === 'Juan');
    expect(juan.risk_level).toBe('At-Risk');
    expect(juan.top_factors.length).toBeGreaterThanOrEqual(1);
    expect(juan.recommendations[0].interventionType).toBe('meeting');
  });

  it('adds no predictions when demo accounts are skipped', async () => {
    const summary = await seed(pool, { ...options, includeDemo: false });
    expect(summary.predictions).toBe(0);
    expect(await predictions()).toHaveLength(0);
  });
});
