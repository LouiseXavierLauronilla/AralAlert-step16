import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertPrediction, insertSection, insertStudent, insertTerm } from '../helpers/adviser.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { insertActiveModel } from '../helpers/model.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';

describe.skipIf(!hasTestDb)('adviser: weekly worklist', () => {
  let pool;
  let app;
  let adviser;
  let client;
  let termId;
  let sectionId;

  const worklist = async () => (await client.get('/api/adviser/worklist')).body.students;
  const student = (lastName) => insertStudent(pool, { sectionId, termId, lastName });

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
    adviser = await insertUser(pool, { role: 'adviser' });
    client = await loggedInClient(app, adviser);
    termId = await insertTerm(pool);
    sectionId = await insertSection(pool, { code: 'BSIT-3A', adviserId: adviser.id, termId });
  });

  it('lists At-Risk first, then Average, Good, Excellent, then unscored', async () => {
    for (const [name, riskLevel] of [
      ['Excellent', 'Excellent'],
      ['Average', 'Average'],
      ['AtRisk', 'At-Risk'],
      ['Good', 'Good'],
    ]) {
      await insertPrediction(pool, await student(name), { riskLevel });
    }
    await student('Unscored');

    const list = await worklist();
    expect(list.map((s) => s.lastName)).toEqual([
      'AtRisk',
      'Average',
      'Good',
      'Excellent',
      'Unscored',
    ]);
    expect(list[4]).toMatchObject({ riskLevel: null, topReason: null, action: null });
  });

  it('names the subject, and words a saved action again with it', async () => {
    await insertPrediction(pool, await student('Cruz'), {
      riskLevel: 'Average',
      actions: [
        { feature: 'prelim_grade', text: 'Old words.', interventionType: 'tutoring' },
        'Second action.',
      ],
    });

    const { body } = await client.get('/api/adviser/worklist');
    expect(body.subject).toEqual({
      code: 'CC 316',
      name: 'Applications Development and Emerging Technologies',
    });
    expect(body.students[0].action).toBe(
      'Offer a catch-up session on the CC 316 lessons covered before the midterm exam.',
    );
  });

  it('names the subject even when the adviser has no students yet', async () => {
    const { body } = await client.get('/api/adviser/worklist');
    expect(body.students).toEqual([]);
    expect(body.subject.code).toBe('CC 316');
  });

  it('puts the higher At-Risk share first inside one level', async () => {
    await insertPrediction(pool, await student('Lower'), { riskLevel: 'At-Risk', atRisk: 0.55 });
    await insertPrediction(pool, await student('Higher'), { riskLevel: 'At-Risk', atRisk: 0.91 });
    expect((await worklist()).map((s) => s.lastName)).toEqual(['Higher', 'Lower']);
  });

  it('uses only the newest prediction, with its first reason and action', async () => {
    const one = await student('Cruz');
    await insertPrediction(pool, one, { riskLevel: 'At-Risk', createdAt: '2026-12-01T00:00:00Z' });
    await insertPrediction(pool, one, {
      riskLevel: 'Average',
      atRisk: 0.3,
      factors: ['First reason.', 'Second reason.'],
      actions: ['First action.', 'Second action.'],
      lowConfidence: true,
    });

    const list = await worklist();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: one.id,
      sectionCode: 'BSIT-3A',
      riskLevel: 'Average',
      atRiskShare: 0.3,
      topReason: 'First reason.',
      action: 'First action.',
      lowConfidence: true,
    });
  });

  it('shows grades with two decimals, also for reasons saved earlier', async () => {
    const savedReason = {
      feature: 'prelim_grade',
      value: 4.2,
      reference: 2,
      direction: 'worse',
      text: 'Early-term grade is 4.2, worse than the 2 of a typical Good student.',
    };
    await insertPrediction(pool, await student('Cruz'), {
      riskLevel: 'At-Risk',
      factors: [savedReason],
    });

    expect((await worklist())[0].topReason).toBe(
      'Early-term grade is 4.20, worse than the 2.00 of a typical Good student.',
    );
  });

  it("leaves out other advisers' students and old terms", async () => {
    await student('Mine');
    const other = await insertUser(pool, { role: 'adviser' });
    const theirs = await insertSection(pool, { code: 'BSCS-2A', adviserId: other.id, termId });
    await insertStudent(pool, { sectionId: theirs, termId, lastName: 'Theirs' });
    const oldTerm = await insertTerm(pool, { schoolYear: '2025-2026', isCurrent: false });
    const old = await insertSection(pool, {
      code: 'BSIT-2A',
      adviserId: adviser.id,
      termId: oldTerm,
    });
    await insertStudent(pool, { sectionId: old, termId: oldTerm, lastName: 'Old' });

    expect((await worklist()).map((s) => s.lastName)).toEqual(['Mine']);
  });

  it('reports moved as better, worse, same or none within the same model version', async () => {
    const improved = await student('Improved');
    await insertPrediction(pool, improved, {
      riskLevel: 'At-Risk',
      createdAt: '2026-12-01T00:00:00Z',
    });
    await insertPrediction(pool, improved, {
      riskLevel: 'Average',
      createdAt: '2026-12-08T00:00:00Z',
    });

    const worse = await student('Worse');
    await insertPrediction(pool, worse, {
      riskLevel: 'Good',
      createdAt: '2026-12-01T00:00:00Z',
    });
    await insertPrediction(pool, worse, {
      riskLevel: 'Average',
      createdAt: '2026-12-08T00:00:00Z',
    });

    const same = await student('Same');
    await insertPrediction(pool, same, {
      riskLevel: 'Good',
      createdAt: '2026-12-01T00:00:00Z',
    });
    await insertPrediction(pool, same, {
      riskLevel: 'Good',
      createdAt: '2026-12-08T00:00:00Z',
    });

    const single = await student('Single');
    await insertPrediction(pool, single, {
      riskLevel: 'Excellent',
      createdAt: '2026-12-08T00:00:00Z',
    });

    const retrained = await student('Retrained');
    const currentModel = await insertActiveModel(pool);
    const oldModel = await insertActiveModel(pool, { version: 99 });
    await insertPrediction(pool, retrained, {
      riskLevel: 'At-Risk',
      modelVersionId: oldModel.id,
      createdAt: '2026-12-01T00:00:00Z',
    });
    await insertPrediction(pool, retrained, {
      riskLevel: 'Good',
      modelVersionId: currentModel.id,
      createdAt: '2026-12-08T00:00:00Z',
    });

    const byName = Object.fromEntries((await worklist()).map((s) => [s.lastName, s.moved]));
    expect(byName).toEqual({
      Improved: 'better',
      Worse: 'worse',
      Same: 'same',
      Single: 'none',
      Retrained: 'none',
    });
  });

  it('flags borderline at a 0.10 gap between top two shares and not at 0.11', async () => {
    const tight = await student('Tight');
    await insertPrediction(pool, tight, {
      riskLevel: 'At-Risk',
      probabilities: { Excellent: 0, Good: 0, Average: 0.45, 'At-Risk': 0.55 },
    });

    const clear = await student('Clear');
    await insertPrediction(pool, clear, {
      riskLevel: 'At-Risk',
      probabilities: { Excellent: 0, Good: 0, Average: 0.445, 'At-Risk': 0.555 },
    });

    const byName = Object.fromEntries((await worklist()).map((s) => [s.lastName, s.borderline]));
    expect(byName).toEqual({ Tight: true, Clear: false });
  });

  it('answers 401 to a visitor and 403 to an admin', async () => {
    const visitor = await newClient(app);
    expect((await visitor.get('/api/adviser/worklist')).status).toBe(401);
    const admin = await loggedInClient(app, await insertUser(pool, { role: 'admin' }));
    expect((await admin.get('/api/adviser/worklist')).status).toBe(403);
  });
});
