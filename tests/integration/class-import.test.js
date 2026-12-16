import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseClassCsv } from '../../src/import/class-csv.js';
import { SUBJECT } from '../../src/ml/subject.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { insertActiveModel } from '../helpers/model.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';

const HEADER =
  'student_no,first_name,last_name,attendance_rate,study_hours_week,prelim_grade,midterm_grade,quiz_avg,activity_avg,prev_gwa,participation';
const STRONG = '2024-0001,Maria,Santos,98,15,1.25,1.5,95,96,1.5,9';
const WEAK = '2024-0002,Jose,Reyes,52,2,4.5,,45,50,3.6,3'; // blank midterm
const MIDDLE = '2024-0003,Ana,Cruz,85,10,2.5,2.75,78,80,2.5,6';
const csv = (...lines) => `${[HEADER, ...lines].join('\n')}\n`;

describe.skipIf(!hasTestDb)('adviser: import class records', () => {
  let pool;
  let app;
  let adviser;
  let client;

  const send = (body = {}, who = client) =>
    who.post('/api/adviser/import', {
      sectionCode: 'BSIT-3C',
      subjectCode: SUBJECT.code,
      program: 'BSIT',
      yearLevel: 3,
      csv: csv(STRONG, WEAK, MIDDLE),
      ...body,
    });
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
    await pool.query(
      `INSERT INTO terms (school_year, semester, is_current) VALUES ('2026-2027', '1st', true)`,
    );
    await insertActiveModel(pool);
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
    adviser = await insertUser(pool, { role: 'adviser', email: 'ana@school.edu' });
    client = await loggedInClient(app, adviser);
  });

  describe('who may use it', () => {
    it('answers 401 to a visitor and 403 to an admin or a student', async () => {
      const visitor = await newClient(app);
      expect((await send({}, visitor)).status).toBe(401);
      expect((await visitor.get('/api/adviser/sections')).status).toBe(401);

      for (const role of ['admin', 'student']) {
        const other = await loggedInClient(app, await insertUser(pool, { role }));
        expect((await send({}, other)).status).toBe(403);
        expect((await other.get('/api/adviser/sections')).status).toBe(403);
      }
      expect(await count('students')).toBe(0);
    });
  });

  describe('a good file', () => {
    it('creates the section, the students, their records and a scored prediction each', async () => {
      const res = await send();
      expect(res.status).toBe(200);
      expect(res.body.section).toMatchObject({ code: 'BSIT-3C', created: true });
      expect(res.body.students).toEqual({ total: 3, created: 3, updated: 0, removed: 0 });
      expect(res.body.subject).toEqual({ code: SUBJECT.code, name: SUBJECT.name });
      expect(res.body.modelVersion).toBe(2);
      const byRisk = res.body.byRisk;
      expect(Object.values(byRisk).reduce((a, b) => a + b, 0)).toBe(3);
      expect(byRisk['At-Risk']).toBeGreaterThanOrEqual(1);
      expect(res.body.lowConfidence).toBe(1);

      const { rows: sections } = await pool.query('SELECT * FROM sections');
      expect(sections).toHaveLength(1);
      expect(sections[0]).toMatchObject({
        code: 'BSIT-3C',
        program: 'BSIT',
        year_level: 3,
        subject_code: SUBJECT.code,
        subject_name: SUBJECT.name,
      });
      expect(sections[0].adviser_id).toBe(adviser.id);

      expect(await count('students')).toBe(3);
      expect(await count('student_records')).toBe(3);
      expect(await count('predictions')).toBe(3);
    });

    it('stores each prediction in the agreed shape', async () => {
      await send();
      const { rows } = await pool.query(
        `SELECT s.student_no, p.* FROM predictions p JOIN students s ON s.id = p.student_id ORDER BY s.student_no`,
      );
      const [strong, weak] = rows;

      expect(['Excellent', 'Good']).toContain(strong.risk_level);
      expect(weak.risk_level).toBe('At-Risk');
      expect(weak.low_confidence).toBe(true);
      expect(strong.low_confidence).toBe(false);

      const total = Object.values(weak.probabilities).reduce((a, b) => a + b, 0);
      expect(total).toBeCloseTo(1, 5);
      expect(Object.keys(weak.probabilities).sort()).toEqual(
        ['At-Risk', 'Average', 'Excellent', 'Good'].sort(),
      );

      expect(weak.top_factors.length).toBeGreaterThanOrEqual(1);
      expect(weak.top_factors.length).toBeLessThanOrEqual(3);
      expect(weak.top_factors[0]).toEqual({
        feature: expect.any(String),
        label: expect.any(String),
        value: expect.any(Number),
        reference: expect.any(Number),
        direction: 'worse',
        text: expect.stringContaining('typical Good student'),
      });
      expect(weak.recommendations[0]).toMatchObject({
        feature: null,
        interventionType: 'meeting',
      });
      expect(weak.model_version_id).toBeGreaterThan(0);
      expect(weak.created_by).toBe(adviser.id);
    });

    it('rounds values to what the database keeps before scoring them', async () => {
      await send({ csv: csv('2024-0009,Mia,Lim,91.234,10.26,1.755,,80,80,2.0,7') });
      const { rows } = await pool.query('SELECT * FROM student_records');
      expect(rows[0]).toMatchObject({
        attendance_rate: 91.23,
        study_hours_week: 10.3,
        prelim_grade: 1.76,
        midterm_grade: null,
      });
    });

    it('uses the upper-case section code and ignores program and year for an existing section', async () => {
      await send({ sectionCode: 'bsit-3c' });
      const again = await send({ sectionCode: 'BSIT-3C', program: 'BSCS', yearLevel: 1 });
      expect(again.status).toBe(200);
      expect(again.body.section.created).toBe(false);
      const { rows } = await pool.query('SELECT code, program, year_level FROM sections');
      expect(rows).toEqual([{ code: 'BSIT-3C', program: 'BSIT', year_level: 3 }]);
    });

    it('writes an audit entry without any student data in it', async () => {
      await send();
      const { rows } = await pool.query(
        `SELECT user_id, action, entity, details FROM audit_logs WHERE action = 'class_import'`,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ user_id: adviser.id, entity: 'section' });
      expect(rows[0].details).toEqual({
        code: 'BSIT-3C',
        subjectCode: SUBJECT.code,
        rows: 3,
        created: 3,
        updated: 0,
        removed: 0,
      });
    });
  });

  describe('uploading again next week', () => {
    it('updates the students and keeps every earlier prediction', async () => {
      await send();
      const week2 = csv(STRONG, '2024-0002,Jose,Reyes,70,6,3.0,3.25,60,65,3.6,5', MIDDLE);
      const res = await send({ csv: week2 });
      expect(res.status).toBe(200);
      expect(res.body.students).toEqual({ total: 3, created: 0, updated: 3, removed: 0 });

      expect(await count('students')).toBe(3);
      expect(await count('student_records')).toBe(3);
      expect(await count('predictions')).toBe(6);

      const { rows } = await pool.query(
        `SELECT p.created_at, p.risk_level FROM predictions p JOIN students s ON s.id = p.student_id
         WHERE s.student_no = '2024-0002' ORDER BY p.id`,
      );
      expect(rows).toHaveLength(2);
      const { rows: record } = await pool.query(
        `SELECT r.midterm_grade FROM student_records r JOIN students s ON s.id = r.student_id WHERE s.student_no = '2024-0002'`,
      );
      expect(record[0].midterm_grade).toBe(3.25);
    });
  });

  describe('a file with problems', () => {
    it('lists every problem by line and column and saves nothing', async () => {
      const bad = csv(
        STRONG,
        '2024-0002,Jose,Reyes,140,2,4.5,,45,50,3.6,3',
        '2024-0003,Ana,Cruz,85,10,9,,78,80,2.5,6',
      );
      const res = await send({ csv: bad });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('IMPORT_INVALID');
      expect(res.body.error.details.errors).toEqual([
        { line: 3, column: 'attendance_rate', message: 'must be from 0 to 100' },
        { line: 4, column: 'prelim_grade', message: 'must be from 1 to 5' },
      ]);
      expect(res.body.error.message).toMatch(/nothing was saved/i);
      for (const table of ['students', 'student_records', 'predictions', 'sections']) {
        expect(await count(table)).toBe(0);
      }
    });

    it('names the missing columns', async () => {
      const res = await send({ csv: 'student_no,first_name\n1,A\n' });
      expect(res.status).toBe(400);
      expect(res.body.error.details.missingColumns).toContain('attendance_rate');
      expect(res.body.error.message).toMatch(/missing/i);
    });

    it('explains an unreadable file', async () => {
      const res = await send({ csv: `${HEADER}\n2024-1,"A,B\n` });
      expect(res.status).toBe(400);
      expect(res.body.error.details.fileError).toMatch(/line 2/i);
      expect(res.body.error.message).toBe(res.body.error.details.fileError);
    });

    it('checks the form fields too', async () => {
      const res = await send({ sectionCode: '', subjectCode: '', csv: '' });
      expect(res.status).toBe(400);
      expect(res.body.error.fields).toMatchObject({
        sectionCode: expect.any(String),
        subjectCode: expect.any(String),
        csv: expect.any(String),
      });
    });

    it('asks for the program and year only when the section is new', async () => {
      const res = await send({ program: undefined, yearLevel: undefined });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
      expect(res.body.error.fields).toMatchObject({
        program: expect.any(String),
        yearLevel: expect.any(String),
      });
      expect(await count('sections')).toBe(0);
    });

    it('refuses a file over 1 MB', async () => {
      const res = await send({ csv: 'x'.repeat(1_200_000) });
      expect(res.status).toBe(413);
    });
  });

  describe("other advisers' data", () => {
    it('will not import into a section that belongs to someone else', async () => {
      const other = await insertUser(pool, { role: 'adviser' });
      await pool.query(
        `INSERT INTO sections (code, program, year_level, term_id, adviser_id, subject_code, subject_name)
         SELECT 'BSIT-3C', 'BSIT', 3, id, $1, $2, $3 FROM terms`,
        [other.id, SUBJECT.code, SUBJECT.name],
      );
      const res = await send();
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SECTION_NOT_YOURS');
      expect(await count('students')).toBe(0);
    });

    it("will not take over another adviser's student", async () => {
      const other = await insertUser(pool, { role: 'adviser' });
      const { rows } = await pool.query(
        `INSERT INTO sections (code, program, year_level, term_id, adviser_id, subject_code, subject_name)
         SELECT 'BSCS-2A', 'BSCS', 2, id, $1, $2, $3 FROM terms RETURNING id`,
        [other.id, SUBJECT.code, SUBJECT.name],
      );
      await pool.query(
        `INSERT INTO students (student_no, first_name, last_name, section_id) VALUES ('2024-0002', 'Pedro', 'Tan', $1)`,
        [rows[0].id],
      );
      const res = await send();
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('IMPORT_INVALID');
      expect(res.body.error.details.errors).toEqual([
        { line: 3, column: 'student_no', message: "belongs to another adviser's class" },
      ]);
      const { rows: students } = await pool.query(
        `SELECT first_name, section_id FROM students WHERE student_no = '2024-0002'`,
      );
      expect(students).toEqual([{ first_name: 'Pedro', section_id: rows[0].id }]);
      expect(await count('student_records')).toBe(0);
    });

    it("adopts a student who is not in anyone's class yet", async () => {
      await pool.query(
        `INSERT INTO students (student_no, first_name, last_name) VALUES ('2024-0002', 'Pedro', 'Tan')`,
      );
      const res = await send();
      expect(res.status).toBe(200);
      expect(res.body.students).toEqual({ total: 3, created: 3, updated: 0, removed: 0 });
    });
  });

  describe('the subject', () => {
    it('asks for the subject', async () => {
      const res = await send({ subjectCode: undefined });
      expect(res.status).toBe(400);
      expect(res.body.error.fields.subjectCode).toMatch(/subject/i);
      expect(await count('students')).toBe(0);
    });

    it('rejects a subject this model was not trained for', async () => {
      const res = await send({ subjectCode: 'CS 101' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
      expect(res.body.error.fields.subjectCode).toMatch(/CC 316/);
      expect(await count('students')).toBe(0);
    });
  });

  describe('when the system is not ready', () => {
    it('says so if there is no current term', async () => {
      await pool.query('UPDATE terms SET is_current = false');
      const res = await send();
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('NO_CURRENT_TERM');
    });

    it('says so if no model is active', async () => {
      await pool.query('UPDATE model_versions SET is_active = false');
      const res = await send();
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('NO_ACTIVE_MODEL');
      expect(await count('students')).toBe(0);
    });
  });

  describe('helpers for the page', () => {
    it('lists only my sections in the current term, with their student counts', async () => {
      await send();
      const other = await insertUser(pool, { role: 'adviser' });
      await pool.query(
        `INSERT INTO sections (code, program, year_level, term_id, adviser_id, subject_code, subject_name)
         SELECT 'BSCS-2A', 'BSCS', 2, id, $1, $2, $3 FROM terms`,
        [other.id, SUBJECT.code, SUBJECT.name],
      );
      const res = await client.get('/api/adviser/sections');
      expect(res.status).toBe(200);
      expect(res.body.subject).toEqual({ code: SUBJECT.code, name: SUBJECT.name });
      expect(res.body.sections).toEqual([
        {
          id: expect.any(Number),
          code: 'BSIT-3C',
          program: 'BSIT',
          yearLevel: 3,
          subjectCode: SUBJECT.code,
          subjectName: SUBJECT.name,
          studentCount: 3,
        },
      ]);
    });

    it('offers a CSV template that the importer accepts', async () => {
      const res = await client.get('/api/adviser/import-template.csv');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/attachment/);
      const parsed = parseClassCsv(res.text);
      expect(parsed.fileError).toBeNull();
      expect(parsed.errors).toEqual([]);
      expect(parsed.rows.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('syncing the class list', () => {
    const NEW = '2024-0004,Liza,Ong,90,12,2.0,2.25,88,90,2.0,8';

    it('adds a student who was not on this class list yet', async () => {
      await send();
      const res = await send({ csv: csv(STRONG, WEAK, MIDDLE, NEW) });
      expect(res.status).toBe(200);
      expect(res.body.students).toEqual({ total: 4, created: 1, updated: 3, removed: 0 });
      expect(await count('students')).toBe(4);
    });

    it('updates a changed student and keeps every earlier prediction', async () => {
      await send();
      const week2 = csv(STRONG, '2024-0002,Jose,Reyes,70,6,3.0,3.25,60,65,3.6,5', MIDDLE);
      const res = await send({ csv: week2 });
      expect(res.status).toBe(200);
      expect(res.body.students).toEqual({ total: 3, created: 0, updated: 3, removed: 0 });
      const { rows: record } = await pool.query(
        `SELECT r.midterm_grade FROM student_records r JOIN students s ON s.id = r.student_id
         WHERE s.student_no = '2024-0002'`,
      );
      expect(record[0].midterm_grade).toBe(3.25);
      expect(await count('predictions')).toBe(6);
    });

    it('does not remove anyone until the adviser confirms', async () => {
      await send();
      const res = await send({ csv: csv(STRONG, WEAK) });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFIRM_REMOVALS');
      expect(res.body.error.details.studentNos).toEqual(['2024-0003']);
      expect(res.body.error.message).toMatch(/2024-0003/);
      expect(await count('students')).toBe(3);
      const { rows } = await pool.query(
        `SELECT student_no FROM students WHERE section_id IS NOT NULL ORDER BY student_no`,
      );
      expect(rows.map((r) => r.student_no)).toEqual(['2024-0001', '2024-0002', '2024-0003']);
      expect(await count('predictions')).toBe(3);
    });

    it('removes missing students after confirmation and reports the three counts', async () => {
      await send();
      const res = await send({ csv: csv(STRONG, NEW), confirmRemovals: true });
      expect(res.status).toBe(200);
      expect(res.body.students).toEqual({ total: 2, created: 1, updated: 1, removed: 2 });

      const { rows } = await pool.query(
        `SELECT student_no, section_id IS NOT NULL AS in_class FROM students ORDER BY student_no`,
      );
      expect(rows).toEqual([
        { student_no: '2024-0001', in_class: true },
        { student_no: '2024-0002', in_class: false },
        { student_no: '2024-0003', in_class: false },
        { student_no: '2024-0004', in_class: true },
      ]);
    });

    it('treats a changed student number as one removed and one added', async () => {
      await send();
      const typo = csv(STRONG, '2024-0009,Jose,Reyes,52,2,4.5,,45,50,3.6,3', MIDDLE);
      const preview = await send({ csv: typo });
      expect(preview.status).toBe(409);
      expect(preview.body.error.details.studentNos).toEqual(['2024-0002']);

      const res = await send({ csv: typo, confirmRemovals: true });
      expect(res.status).toBe(200);
      expect(res.body.students).toEqual({ total: 3, created: 1, updated: 2, removed: 1 });
    });

    it('keeps a removed students records, scores, notes and login', async () => {
      await send();
      const { rows: student } = await pool.query(
        `SELECT id FROM students WHERE student_no = '2024-0003'`,
      );
      const user = await insertUser(pool, { role: 'student', email: 'ana@school.test' });
      await pool.query('UPDATE students SET user_id = $1 WHERE id = $2', [user.id, student[0].id]);
      await pool.query(
        `INSERT INTO interventions (student_id, type, notes, status)
         VALUES ($1, 'meeting', 'Catch up on quizzes', 'open')`,
        [student[0].id],
      );

      const res = await send({ csv: csv(STRONG, WEAK), confirmRemovals: true });
      expect(res.status).toBe(200);
      expect(res.body.students.removed).toBe(1);

      const { rows } = await pool.query(
        `SELECT s.section_id, s.user_id,
                (SELECT count(*)::int FROM student_records r WHERE r.student_id = s.id) AS records,
                (SELECT count(*)::int FROM predictions p WHERE p.student_id = s.id) AS predictions,
                (SELECT count(*)::int FROM interventions i WHERE i.student_id = s.id) AS notes
         FROM students s WHERE s.student_no = '2024-0003'`,
      );
      expect(rows[0]).toEqual({
        section_id: null,
        user_id: user.id,
        records: 1,
        predictions: 1,
        notes: 1,
      });
    });

    it('puts a removed student back on the list with their history', async () => {
      await send();
      await send({ csv: csv(STRONG, WEAK), confirmRemovals: true });
      const back = await send({ csv: csv(STRONG, WEAK, MIDDLE) });
      expect(back.status).toBe(200);
      expect(back.body.students).toEqual({ total: 3, created: 1, updated: 2, removed: 0 });
      const { rows } = await pool.query(
        `SELECT count(*)::int AS n FROM predictions p JOIN students s ON s.id = p.student_id
         WHERE s.student_no = '2024-0003'`,
      );
      expect(rows[0].n).toBe(2);
    });

    it('writes removed as a count in the audit log, never a student number', async () => {
      await send();
      await send({ csv: csv(STRONG, WEAK), confirmRemovals: true });
      const { rows } = await pool.query(
        `SELECT details FROM audit_logs WHERE action = 'class_import' ORDER BY id DESC LIMIT 1`,
      );
      expect(rows[0].details).toEqual({
        code: 'BSIT-3C',
        subjectCode: SUBJECT.code,
        rows: 2,
        created: 0,
        updated: 2,
        removed: 1,
      });
      expect(JSON.stringify(rows[0].details)).not.toMatch(/2024-/);
    });
  });
});
