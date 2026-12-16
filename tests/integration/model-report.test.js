import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
      version: 2,
      synthetic: true,
      dataset: { name: 'synthetic-cc316-v2.csv', rows: 2000, trainRows: 1599, testRows: 401 },
      labels: ['Excellent', 'Good', 'Average', 'At-Risk'],
    });
    // The numbers in models/model-v2.report.txt.
    expect(res.body.test.macroF1).toBeCloseTo(0.87, 3);
    expect(res.body.targets.atRiskRecall).toMatchObject({ target: 0.85, met: true });
    expect(res.body.baseline.macroF1).toBeCloseTo(0.852, 3);
    expect(res.body.confusionMatrix[3]).toEqual([0, 0, 8, 58]);
    expect(res.body.importance[0].label).toBe('Early-term grade');
    expect(res.body.importance).toHaveLength(8);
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
      status: expect.stringMatching(/to be confirmed/i),
    });
    expect(res.body.subject.gradingParts.map((p) => p.label)).toEqual([
      'Quizzes',
      'Graded oral recitation',
      'Projects, assignments, final reports',
      'Term examination',
    ]);
    expect(res.body.subject.assumptions.length).toBeGreaterThan(0);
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
