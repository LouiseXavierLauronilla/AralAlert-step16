import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertPrediction, insertSection, insertStudent, insertTerm } from '../helpers/adviser.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';
import {
  MIDTERM_NOTE,
  NOT_IN_CLASS_MESSAGE,
  NO_PREDICTION_MESSAGE,
  PROTOTYPE_NOTE,
  UNLINKED_MESSAGE,
  studentLevel,
} from '../../src/services/student-advice.js';

describe.skipIf(!hasTestDb)('GET /api/student/status', () => {
  let pool;
  let app;
  let termId;
  let sectionId;
  let adviser;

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
    termId = await insertTerm(pool);
    sectionId = await insertSection(pool, { code: 'BSIT-3A', adviserId: adviser.id, termId });
  });

  async function linkedStudent({ lastName = 'Santos', prediction } = {}) {
    const record = await insertStudent(pool, { sectionId, termId, lastName });
    const user = await insertUser(pool, { role: 'student', fullName: `Ana ${lastName}` });
    await pool.query('UPDATE students SET user_id = $1 WHERE id = $2', [user.id, record.id]);
    if (prediction) await insertPrediction(pool, record, prediction);
    const client = await loggedInClient(app, user);
    return { record, user, client };
  }

  const status = (client) => client.get('/api/student/status');

  it('answers 401 without a session', async () => {
    const res = await (await newClient(app)).get('/api/student/status');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each(['adviser', 'admin'])('answers 403 to a signed-in %s', async (role) => {
    const client = await loggedInClient(app, await insertUser(pool, { role }));
    const res = await status(client);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('tells an unlinked student to ask the adviser or admin', async () => {
    const client = await loggedInClient(app, await insertUser(pool, { role: 'student' }));
    const res = await status(client);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_LINKED', message: UNLINKED_MESSAGE });
  });

  it('tells a student who was removed from the class that they are not in a class right now', async () => {
    const { record, client } = await linkedStudent({
      prediction: { riskLevel: 'At-Risk', factors: [worseReason('quiz_avg')], atRisk: 0.9 },
    });
    await pool.query('UPDATE students SET section_id = NULL WHERE id = $1', [record.id]);

    const res = await status(client);

    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_IN_CLASS', message: NOT_IN_CLASS_MESSAGE });
    expect(JSON.stringify(res.body)).not.toContain('Needs attention');
  });

  it('tells a linked student with no score that grades are not saved yet', async () => {
    const { client } = await linkedStudent();
    const res = await status(client);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({
      code: 'NO_PREDICTION',
      message: NO_PREDICTION_MESSAGE,
    });
  });

  it.each(['Excellent', 'Good', 'Average', 'At-Risk'])(
    'words the %s level the way the student page should',
    async (riskLevel) => {
      const { client } = await linkedStudent({
        prediction: { riskLevel, factors: [worseReason('quiz_avg')] },
      });
      const res = await status(client);
      expect(res.status).toBe(200);
      expect(res.body.level).toEqual(studentLevel(riskLevel));
      expect(res.body.subject).toEqual({
        code: 'CC 316',
        name: 'Applications Development and Emerging Technologies',
      });
      expect(res.body.term).toEqual({ schoolYear: '2026-2027', semester: '1st' });
      expect(res.body.scoredAt).toEqual(expect.any(String));
      expect(res.body.note).toBe(PROTOTYPE_NOTE);
    },
  );

  it("gives only this student's data, never another student's id or scores", async () => {
    const ana = await linkedStudent({
      lastName: 'Cruz',
      prediction: {
        riskLevel: 'Average',
        factors: [worseReason('attendance_rate')],
      },
    });
    const ben = await linkedStudent({
      lastName: 'Reyes',
      prediction: {
        riskLevel: 'At-Risk',
        factors: [worseReason('quiz_avg')],
        atRisk: 0.9,
      },
    });

    const mine = await status(ana.client);
    const theirs = await status(ben.client);
    expect(mine.status).toBe(200);
    expect(theirs.status).toBe(200);
    expect(mine.body.level.label).toBe('Passing, but close to the line');
    expect(theirs.body.level.label).toBe('Needs attention');
    expect(mine.body.reasons[0].feature).toBe('attendance_rate');
    expect(theirs.body.reasons[0].feature).toBe('quiz_avg');
    expect(mine.body).not.toHaveProperty('student');
    // Look at the keys, not at digits: "2" also appears in the school year and in scores.
    const keys = [];
    const collect = (value) => {
      if (value && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          keys.push(key);
          collect(inner);
        }
      }
    };
    collect(mine.body);
    expect(keys.filter((key) => /^id$|Id$/.test(key))).toEqual([]);
    expect(JSON.stringify(mine.body)).not.toContain('Reyes');
  });

  it('does not let a student open another student by putting an id in the address', async () => {
    const ana = await linkedStudent({
      prediction: { riskLevel: 'Good', factors: [worseReason('quiz_avg')] },
    });
    const other = await insertStudent(pool, { sectionId, termId, lastName: 'Other' });
    await insertPrediction(pool, other, { riskLevel: 'At-Risk' });

    expect((await ana.client.get(`/api/student/status/${other.id}`)).status).toBe(404);
    expect((await ana.client.get(`/api/adviser/students/${other.id}`)).status).toBe(403);
  });

  it('leaves follow-up notes, vote shares and adviser numbers out of the reply', async () => {
    const { record, client } = await linkedStudent({
      prediction: {
        riskLevel: 'At-Risk',
        atRisk: 0.8,
        lowConfidence: true,
        factors: [
          {
            feature: 'prelim_grade',
            direction: 'worse',
            value: 4.2,
            reference: 2,
            text: 'Early-term grade is 4.2, worse than the 2 of a typical Good student.',
          },
        ],
        actions: [
          {
            feature: 'prelim_grade',
            text: 'Offer a catch-up session.',
            interventionType: 'tutoring',
          },
        ],
      },
    });
    await pool.query(
      `INSERT INTO interventions (student_id, adviser_id, type, notes, status)
       VALUES ($1, $2, 'follow-up', 'Talked about absences in secret.', 'open')`,
      [record.id, adviser.id],
    );

    const res = await status(client);
    expect(res.status).toBe(200);
    expect(res.body.midtermNote).toBe(MIDTERM_NOTE);
    expect(res.body.numbers.find((n) => n.feature === 'midterm_grade').value).toBeNull();
    expect(res.body.reasons[0].text).toBe(
      'Compared with students who are doing well in CC 316, your early-term grade is weaker.',
    );
    expect(
      res.body.actions.some((a) =>
        a.text.includes('Review the topics from the early weeks of the term'),
      ),
    ).toBe(true);
    expect(res.body).not.toHaveProperty('probabilities');
    expect(res.body).not.toHaveProperty('history');
    expect(res.body).not.toHaveProperty('followups');
    expect(res.body).not.toHaveProperty('recommendations');
    const dumped = JSON.stringify(res.body);
    expect(dumped).not.toMatch(/Talked about absences|typical Good student|likely to fail|0\.8/i);
    expect(dumped).not.toMatch(/vote|fail/i);
  });
});

function worseReason(feature) {
  return { feature, direction: 'worse' };
}
