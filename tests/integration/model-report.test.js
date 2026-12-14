import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { insertActiveModel } from '../helpers/model.js';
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
      version: 1,
      synthetic: true,
      dataset: { name: 'synthetic-v1.csv', rows: 2000, trainRows: 1600, testRows: 400 },
      labels: ['Excellent', 'Good', 'Average', 'At-Risk'],
    });
    expect(res.body.test.macroF1).toBeCloseTo(0.798, 3);
    expect(res.body.targets.atRiskRecall).toMatchObject({ target: 0.85, met: false });
    expect(res.body.baseline.macroF1).toBeCloseTo(0.786, 3);
    expect(res.body.confusionMatrix[3]).toEqual([0, 0, 17, 88]);
    expect(res.body.importance[0].label).toBe('Prelim grade');
    expect(res.body.importance).toHaveLength(8);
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
