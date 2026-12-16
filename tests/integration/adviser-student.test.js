import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertPrediction, insertSection, insertStudent, insertTerm } from '../helpers/adviser.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { createTestApp, insertUser, loggedInClient } from '../helpers/app.js';

describe.skipIf(!hasTestDb)('adviser: one student', () => {
  let pool;
  let app;
  let adviser;
  let client;
  let termId;
  let sectionId;

  const open = (id) => client.get(`/api/adviser/students/${id}`);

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

  it('names the subject, and words a saved action again with it', async () => {
    const one = await insertStudent(pool, { sectionId, termId });
    await insertPrediction(pool, one, {
      riskLevel: 'Average',
      actions: [
        { feature: 'attendance_rate', text: 'Old words.', interventionType: 'attendance check' },
        'Second action.',
      ],
    });

    const res = await open(one.id);
    expect(res.body.subject).toEqual({
      code: 'CC 316',
      name: 'Applications Development and Emerging Technologies',
    });
    expect(res.body.latest.recommendations.map((a) => a.text)).toEqual([
      'Talk to the student about absences and what keeps them from CC 316 class.',
      'Second action.',
    ]);
  });

  it('returns the newest result, its inputs and the earlier weeks', async () => {
    const one = await insertStudent(pool, { sectionId, termId, lastName: 'Cruz' });
    await insertPrediction(pool, one, {
      riskLevel: 'At-Risk',
      atRisk: 0.8,
      createdAt: '2026-12-01T00:00:00Z',
    });
    await insertPrediction(pool, one, {
      riskLevel: 'Average',
      atRisk: 0.4,
      factors: ['A.', 'B.', 'C.'],
      actions: ['Meet the student.'],
      lowConfidence: true,
    });

    const res = await open(one.id);
    expect(res.status).toBe(200);
    expect(res.body.student).toMatchObject({ lastName: 'Cruz', sectionCode: 'BSIT-3A' });
    expect(res.body.latest.riskLevel).toBe('Average');
    expect(res.body.latest.lowConfidence).toBe(true);
    expect(res.body.latest.topFactors.map((f) => f.text)).toEqual(['A.', 'B.', 'C.']);
    expect(res.body.latest.recommendations[0].text).toBe('Meet the student.');
    expect(res.body.latest.probabilities['At-Risk']).toBe(0.4);
    expect(res.body.inputs[0]).toEqual({ label: 'Attendance', value: 62.5, unit: '%' });
    expect(res.body.inputs).toHaveLength(8);
    expect(res.body.inputs.find((i) => i.label === 'Midterm grade').value).toBeNull();
    expect(res.body.history).toEqual([
      { scoredAt: '2026-12-01T00:00:00.000Z', riskLevel: 'At-Risk', atRiskShare: 0.8 },
    ]);
  });

  it('shows grades with two decimals, also for reasons saved earlier', async () => {
    const savedReason = {
      feature: 'prelim_grade',
      value: 4.2,
      reference: 2,
      direction: 'worse',
      text: 'Early-term grade is 4.2, worse than the 2 of a typical Good student.',
    };
    const one = await insertStudent(pool, { sectionId, termId });
    await insertPrediction(pool, one, { riskLevel: 'At-Risk', factors: [savedReason] });

    const res = await open(one.id);
    expect(res.body.latest.topFactors[0]).toMatchObject({
      feature: 'prelim_grade',
      text: 'Early-term grade is 4.20, worse than the 2.00 of a typical Good student.',
    });
  });

  it('returns latest null for a student with no score', async () => {
    const one = await insertStudent(pool, { sectionId, termId });
    const res = await open(one.id);
    expect(res.status).toBe(200);
    expect(res.body.latest).toBeNull();
    expect(res.body.history).toEqual([]);
  });

  it("answers 404 for another adviser's student", async () => {
    const other = await insertUser(pool, { role: 'adviser' });
    const theirs = await insertSection(pool, { code: 'BSCS-2A', adviserId: other.id, termId });
    const one = await insertStudent(pool, { sectionId: theirs, termId });
    expect((await open(one.id)).status).toBe(404);
  });

  it.each(['999', 'abc', '1.5', '99999999999'])('answers 404 for the id %s', async (id) => {
    expect((await open(id)).status).toBe(404);
  });
});
