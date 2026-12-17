import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { backtestCsvTemplate } from '../../src/import/template.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { insertActiveModel } from '../helpers/model.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';
import { generatePastClass, toPastClassCsv } from '../../scripts/generate-past-class.js';

const HEADER =
  'attendance_rate,study_hours_week,prelim_grade,midterm_grade,quiz_avg,activity_avg,prev_gwa,participation,final_grade';
const csv = (...lines) => `${[HEADER, ...lines].join('\n')}\n`;
const pastClass = toPastClassCsv(generatePastClass({ rows: 60, seed: 5 }));

describe.skipIf(!hasTestDb)('back-test', () => {
  let pool;
  let app;

  const as = async (role) => loggedInClient(app, await insertUser(pool, { role }));
  const count = async (table) =>
    (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    await insertActiveModel(pool);
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
  });

  describe('who may use it', () => {
    it('answers 401 to a visitor and 403 to a student', async () => {
      const visitor = await newClient(app);
      expect((await visitor.post('/api/model/backtest', { csv: pastClass })).status).toBe(401);
      expect((await visitor.get('/api/model/backtest-template.csv')).status).toBe(401);

      const student = await as('student');
      expect((await student.post('/api/model/backtest', { csv: pastClass })).status).toBe(403);
      expect((await student.get('/api/model/backtest-template.csv')).status).toBe(403);
    });

    it.each(['adviser', 'admin'])('lets an %s run a back-test', async (role) => {
      const res = await (await as(role)).post('/api/model/backtest', { csv: pastClass });
      expect(res.status).toBe(200);
      expect(res.body.rows).toBe(60);
    });

    it('needs the CSRF token like every other change', async () => {
      const client = await as('adviser');
      client.csrf = 'wrong';
      expect((await client.post('/api/model/backtest', { csv: pastClass })).status).toBe(403);
    });
  });

  describe('a good past class', () => {
    it('answers with the confusion matrix and scores for the active model', async () => {
      const res = await (await as('adviser')).post('/api/model/backtest', { csv: pastClass });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        modelVersion: expect.any(Number),
        rows: 60,
        labels: ['Excellent', 'Good', 'Average', 'At-Risk'],
      });
      const total = res.body.confusionMatrix.flat().reduce((a, b) => a + b, 0);
      expect(total).toBe(60);
      expect(res.body.accuracy).toBeGreaterThan(0.7);
      expect(res.body.macroF1).toBeGreaterThan(0.6);
      expect(res.body.atRisk.total).toBeGreaterThan(0);
      expect(res.body.modelTest.macroF1).toBeCloseTo(0.87, 3);
      expect(Array.isArray(res.body.warnings)).toBe(true);
    });

    it('saves nothing about the students: no students, records, predictions or sections', async () => {
      await (await as('adviser')).post('/api/model/backtest', { csv: pastClass });
      for (const table of ['students', 'student_records', 'predictions', 'sections']) {
        expect(await count(table)).toBe(0);
      }
    });

    it('writes one audit entry with counts only', async () => {
      const adviser = await insertUser(pool, { role: 'adviser' });
      const client = await loggedInClient(app, adviser);
      const res = await client.post('/api/model/backtest', { csv: pastClass });
      const { rows } = await pool.query(
        `SELECT user_id, action, details FROM audit_logs WHERE action = 'backtest.run'`,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].user_id).toBe(adviser.id);
      expect(rows[0].details).toEqual({ rows: 60, modelVersion: res.body.modelVersion });
    });

    it('accepts the template it hands out', async () => {
      const client = await as('adviser');
      const template = await client.get('/api/model/backtest-template.csv');
      expect(template.status).toBe(200);
      expect(template.headers['content-type']).toMatch(/text\/csv/);
      expect(template.text).toBe(backtestCsvTemplate());
      const res = await client.post('/api/model/backtest', { csv: template.text });
      expect(res.status).toBe(200);
      expect(res.body.rows).toBe(3);
    });
  });

  describe('a file with problems', () => {
    it('lists every problem by line and column and scores nothing', async () => {
      const res = await (
        await as('adviser')
      ).post('/api/model/backtest', {
        csv: csv('95,14,1.75,2.0,90,92,1.9,9,1.75', '95,14,1.75,2.0,90,92,1.9,9,9'),
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BACKTEST_INVALID');
      expect(res.body.error.details.errors).toEqual([
        { line: 3, column: 'final_grade', message: 'must be from 1 to 5' },
      ]);
      expect(await count('audit_logs')).toBe(1); // only the login, no back-test entry
    });

    it('names the missing columns', async () => {
      const res = await (
        await as('adviser')
      ).post('/api/model/backtest', { csv: 'attendance_rate,final_grade\n90,2\n' });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/missing these columns: .*study_hours_week/);
    });

    it('asks for a file, and refuses one over 1 MB', async () => {
      const client = await as('adviser');
      const none = await client.post('/api/model/backtest', {});
      expect(none.status).toBe(400);
      expect(none.body.error.fields.csv).toBe('Choose a CSV file.');
      const big = await client.post('/api/model/backtest', { csv: 'x'.repeat(1_000_001) });
      expect(big.status).toBe(400);
      expect(big.body.error.fields.csv).toMatch(/1 MB/);
    });
  });

  it('says so when no model is active', async () => {
    await pool.query('UPDATE model_versions SET is_active = false');
    const res = await (await as('adviser')).post('/api/model/backtest', { csv: pastClass });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('NO_ACTIVE_MODEL');
  });
});
