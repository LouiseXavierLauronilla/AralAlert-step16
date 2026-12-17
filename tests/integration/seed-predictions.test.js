import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../../src/paths.js';
import { seed } from '../../src/seed.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';

const MODEL_V1 = path.join(ROOT_DIR, 'models', 'model-v1.json');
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
  describe('when the active model changes', () => {
    const versionsUsed = async () =>
      (
        await pool.query(
          `SELECT m.version, count(*)::int AS n FROM predictions p
           JOIN model_versions m ON m.id = p.model_version_id GROUP BY m.version ORDER BY m.version`,
        )
      ).rows;

    it('scores the demo students again with the new model and keeps the old scores as history', async () => {
      await seed(pool, { ...options, modelPath: MODEL_V1 });
      expect(await versionsUsed()).toEqual([{ version: 1, n: 80 }]);

      const summary = await seed(pool, options);
      expect(summary.predictions).toBe(80);
      expect(await versionsUsed()).toEqual([
        { version: 1, n: 80 },
        { version: 3, n: 80 },
      ]);

      // The newest prediction of every student is from the active model, which is what the worklist shows.
      const { rows } = await pool.query(
        `SELECT DISTINCT ON (p.student_id) m.is_active
         FROM predictions p JOIN model_versions m ON m.id = p.model_version_id
         ORDER BY p.student_id, p.created_at DESC, p.id DESC`,
      );
      expect(rows).toHaveLength(80);
      expect(rows.every((row) => row.is_active)).toBe(true);
    });

    it('does not score them a third time', async () => {
      await seed(pool, { ...options, modelPath: MODEL_V1 });
      await seed(pool, options);
      const third = await seed(pool, options);
      expect(third.predictions).toBe(0);
      expect(await versionsUsed()).toEqual([
        { version: 1, n: 80 },
        { version: 3, n: 80 },
      ]);
    });

    it('does not re-score with a model that is not the active one', async () => {
      await pool.query(
        `INSERT INTO model_versions (version, algorithm, params, metrics, feature_importance, confusion_matrix,
           model_json, preprocess_json, is_active)
         VALUES (7, 'RandomForest', '{}', '{}', '[]', '[]', '{}', '{}', true)`,
      );
      expect((await seed(pool, options)).predictions).toBe(80);
      expect((await seed(pool, options)).predictions).toBe(0);
    });
  });
});
