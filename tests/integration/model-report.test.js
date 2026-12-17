import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateDataset } from '../../scripts/generate-dataset.js';
import { verifyMetrics } from '../../public/js/pages/report-metrics.js';
import { trainModel } from '../../src/ml/trainer.js';
import { storeModel } from '../../src/services/models.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { insertActiveModel } from '../helpers/model.js';
import { SUBJECT_PROFILE } from '../../src/ml/subject.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';

describe.skipIf(!hasTestDb)('model report', () => {
  let pool;
  let app;

  const as = async (role) => loggedInClient(app, await insertUser(pool, { role }));

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
  });

  it.each(['adviser', 'admin'])('shows the active model to an %s', async (role) => {
    await insertActiveModel(pool);
    const res = await (await as(role)).get('/api/model/report');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      version: 3,
      synthetic: true,
      dataset: { name: 'synthetic-cc316-v2.csv', rows: 2000, trainRows: 1599, testRows: 401 },
      labels: ['Excellent', 'Good', 'Average', 'At-Risk'],
    });
    // The numbers in models/model-v3.report.txt.
    expect(res.body.test.macroF1).toBeCloseTo(0.87, 3);
    expect(res.body.targets.atRiskRecall).toMatchObject({ target: 0.85, met: true });
    expect(res.body.baseline.macroF1).toBeCloseTo(0.852, 3);
    expect(res.body.confusionMatrix[3]).toEqual([0, 0, 8, 58]);
    expect(res.body.importance[0].label).toBe('Early-term grade');
    expect(res.body.importance).toHaveLength(8);
    expect(res.body.profile).toBeTruthy();
    expect(res.body.profile.counts.all).toBeDefined();
    expect(verifyMetrics(res.body.confusionMatrix, res.body.labels, res.body.test).allMatch).toBe(
      true,
    );
  });

  it('returns null for profile on an older model without dataset profile data', async () => {
    await insertActiveModel(pool, { profile: undefined });
    const res = await (await as('adviser')).get('/api/model/report');
    expect(res.status).toBe(200);
    expect(res.body.profile).toBeNull();
  });

  it('says no subject for a model file that was trained before one was chosen', async () => {
    await insertActiveModel(pool, { subject: undefined });
    const res = await (await as('admin')).get('/api/model/report');
    expect(res.body.subject).toBeNull();
  });

  it('names the subject the active model was trained for, with its grading rules', async () => {
    await insertActiveModel(pool, { subject: SUBJECT_PROFILE });
    const res = await (await as('adviser')).get('/api/model/report');
    expect(res.body.subject).toMatchObject({
      code: 'CC 316',
      name: 'Applications Development and Emerging Technologies',
      status: expect.stringMatching(/sample grading system/i),
    });
    expect(res.body.subject.gradingParts.map((p) => p.label)).toEqual([
      'Quizzes',
      'Graded oral recitation',
      'Projects, assignments, final reports',
      'Term examination',
    ]);
    expect(res.body.subject.assumptions.length).toBeGreaterThan(0);
  });

  it('returns null for comparison on an older model without comparison data', async () => {
    const trained = trainModel(generateDataset({ rows: 120, seed: 5 }), {
      bestParams: { nEstimators: 5, maxFeatures: 0.5, maxDepth: 3 },
      folds: 2,
      seed: 1,
      version: 97,
    });
    const { comparison: _omitted, ...olderMetrics } = trained.metrics;
    await storeModel(pool, { ...trained, metrics: olderMetrics });
    const res = await (await as('adviser')).get('/api/model/report');
    expect(res.status).toBe(200);
    expect(res.body.comparison).toBeNull();
  });

  it('returns the three-algorithm comparison when present on the active model', async () => {
    const trained = trainModel(generateDataset({ rows: 120, seed: 5 }), {
      bestParams: { nEstimators: 5, maxFeatures: 0.5, maxDepth: 3 },
      folds: 2,
      seed: 1,
      version: 98,
    });
    await storeModel(pool, trained);
    const res = await (await as('adviser')).get('/api/model/report');
    expect(res.status).toBe(200);
    expect(res.body.comparison.map((c) => c.algorithm)).toEqual([
      'Random Forest',
      'Decision Tree',
      'Logistic Regression',
    ]);
    for (const row of res.body.comparison) {
      expect(row.cvMacroF1).toBeGreaterThan(0);
      expect(row.macroF1).toBeGreaterThan(0);
      expect(row.accuracy).toBeGreaterThan(0);
      expect(row.atRiskRecall).toBeGreaterThanOrEqual(0);
    }
  });

  it('answers 401 to a visitor and 403 to a student', async () => {
    expect((await (await newClient(app)).get('/api/model/report')).status).toBe(401);
    expect((await (await as('student')).get('/api/model/report')).status).toBe(403);
  });

  it('says so clearly when no model is active', async () => {
    const res = await (await as('admin')).get('/api/model/report');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NO_ACTIVE_MODEL');
  });
});
