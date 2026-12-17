import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertPrediction, insertSection, insertStudent, insertTerm } from '../helpers/adviser.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';
import { insertActiveModel } from '../helpers/model.js';
import { SUBJECT } from '../../src/ml/subject.js';

describe.skipIf(!hasTestDb)('admin: overview totals', () => {
  let pool;
  let app;
  let client; // signed in as admin

  const overview = async () => {
    const res = await client.get('/api/admin/overview');
    expect(res.status).toBe(200);
    return res.body;
  };

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
    client = await loggedInClient(app, await insertUser(pool, { role: 'admin' }));
  });

  it('answers 401 to a visitor and 403 to an adviser or a student', async () => {
    expect((await (await newClient(app)).get('/api/admin/overview')).status).toBe(401);
    for (const role of ['adviser', 'student']) {
      const other = await loggedInClient(app, await insertUser(pool, { role }));
      expect((await other.get('/api/admin/overview')).status, role).toBe(403);
    }
  });

  it('names the subject the results are for', async () => {
    expect((await overview()).subject).toEqual({ code: SUBJECT.code, name: SUBJECT.name });
  });

  it('counts accounts by role, inactive ones apart, and temporary passwords', async () => {
    await insertUser(pool, { role: 'adviser' });
    await insertUser(pool, { role: 'adviser', isActive: false, mustChangePassword: true });
    await insertUser(pool, { role: 'student', mustChangePassword: true });

    expect((await overview()).accounts).toEqual({
      admin: { active: 1, inactive: 0 },
      adviser: { active: 1, inactive: 1 },
      student: { active: 1, inactive: 0 },
      tempPassword: 1, // the deactivated one needs no attention
      unlinkedStudents: 1, // the student account has no class record
    });
  });

  it('counts active student accounts that are not linked to a class record', async () => {
    const termId = await insertTerm(pool);
    const sectionId = await insertSection(pool, { code: 'BSIT-3A', adviserId: null, termId });
    const linked = await insertUser(pool, { role: 'student' });
    const record = await insertStudent(pool, { sectionId, termId });
    await pool.query('UPDATE students SET user_id = $1 WHERE id = $2', [linked.id, record.id]);
    await insertUser(pool, { role: 'student' }); // made before linking existed
    await insertUser(pool, { role: 'student' });
    await insertUser(pool, { role: 'student', isActive: false }); // cannot sign in: not counted
    await insertUser(pool, { role: 'adviser' }); // only students are linked to records

    const { accounts } = await overview();
    expect(accounts.student).toEqual({ active: 3, inactive: 1 });
    expect(accounts.unlinkedStudents).toBe(2);
  });

  it('keeps a deactivated but linked account out of the unlinked count', async () => {
    const termId = await insertTerm(pool);
    const sectionId = await insertSection(pool, { code: 'BSIT-3A', adviserId: null, termId });
    const user = await insertUser(pool, { role: 'student' });
    const record = await insertStudent(pool, { sectionId, termId });
    await pool.query('UPDATE students SET user_id = $1 WHERE id = $2', [user.id, record.id]);
    await pool.query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);
    expect((await overview()).accounts.unlinkedStudents).toBe(0);
  });

  it('lists this term’s sections with adviser and student count', async () => {
    const termId = await insertTerm(pool);
    const adviser = await insertUser(pool, { fullName: 'Maria Santos' });
    const full = await insertSection(pool, { code: 'BSIT-3A', adviserId: adviser.id, termId });
    await insertSection(pool, { code: 'BSIT-3B', adviserId: null, termId }); // empty, no adviser
    await insertStudent(pool, { sectionId: full, termId });
    await insertStudent(pool, { sectionId: full, termId });
    const old = await insertTerm(pool, { schoolYear: '2025-2026', isCurrent: false });
    await insertSection(pool, { code: 'OLD-1A', adviserId: adviser.id, termId: old });

    const body = await overview();
    expect(body.term).toEqual({ schoolYear: '2026-2027', semester: '1st' });
    expect(body.sections).toEqual([
      { code: 'BSIT-3A', adviser: 'Maria Santos', students: 2 },
      { code: 'BSIT-3B', adviser: null, students: 0 },
    ]);
  });

  it('counts each student once, by the newest result, in this term only', async () => {
    const termId = await insertTerm(pool);
    const sectionId = await insertSection(pool, { code: 'BSIT-3A', adviserId: null, termId });
    const one = await insertStudent(pool, { sectionId, termId });
    await insertPrediction(pool, one, { riskLevel: 'At-Risk', createdAt: '2026-12-01T00:00:00Z' });
    await insertPrediction(pool, one, { riskLevel: 'Good' });
    const two = await insertStudent(pool, { sectionId, termId });
    await insertPrediction(pool, two, { riskLevel: 'At-Risk' });
    await insertStudent(pool, { sectionId, termId }); // never scored

    const old = await insertTerm(pool, { schoolYear: '2025-2026', isCurrent: false });
    const oldSection = await insertSection(pool, { code: 'OLD-1A', adviserId: null, termId: old });
    const past = await insertStudent(pool, { sectionId: oldSection, termId: old });
    await insertPrediction(pool, past, { riskLevel: 'Excellent' });

    expect((await overview()).risk).toEqual({
      'At-Risk': 1,
      Average: 0,
      Good: 1,
      Excellent: 0,
      notScored: 1,
    });
  });

  it('never includes a student’s name or number', async () => {
    const termId = await insertTerm(pool);
    const sectionId = await insertSection(pool, { code: 'BSIT-3A', adviserId: null, termId });
    const one = await insertStudent(pool, { sectionId, termId, lastName: 'Zyxwvut' });
    await insertPrediction(pool, one, { riskLevel: 'At-Risk' });
    const { rows } = await pool.query('SELECT student_no FROM students WHERE id = $1', [one.id]);

    const text = JSON.stringify(await overview());
    expect(text).not.toContain('Zyxwvut');
    expect(text).not.toContain(rows[0].student_no);
  });

  it('describes the active model without sending the model itself', async () => {
    await insertActiveModel(pool);
    const { model } = await overview();
    expect(model).toEqual({
      version: 3,
      algorithm: expect.any(String),
      trainedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      synthetic: true,
      rows: 2000,
    });
    const report = await client.get('/api/model/report');
    expect(model.trainedAt).toBe(report.body.trainedAt);
  });

  it('answers null for a missing model or term, with empty totals', async () => {
    expect(await overview()).toMatchObject({
      model: null,
      term: null,
      sections: [],
      risk: { 'At-Risk': 0, Average: 0, Good: 0, Excellent: 0, notScored: 0 },
    });
  });
});
