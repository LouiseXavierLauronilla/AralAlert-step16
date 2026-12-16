import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';

const TABLES = [
  'audit_logs',
  'interventions',
  'model_versions',
  'predictions',
  'recommendation_rules',
  'schema_migrations',
  'sections',
  'session',
  'student_records',
  'students',
  'terms',
  'training_datasets',
  'training_jobs',
  'users',
];

const goodRecord = {
  attendance_rate: 90,
  study_hours_week: 10,
  prelim_grade: 2,
  midterm_grade: 2.25,
  quiz_avg: 85,
  activity_avg: 88,
  prev_gwa: 2,
  participation: 8,
};

describe.skipIf(!hasTestDb)('database schema', () => {
  let pool;

  const insertUser = (email, role = 'adviser') =>
    pool.query(
      `INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, 'x', 'Test User', $2) RETURNING id`,
      [email, role],
    );
  const insertTerm = (year = '2026-2027', semester = '1st', current = false) =>
    pool.query(
      `INSERT INTO terms (school_year, semester, is_current) VALUES ($1, $2, $3) RETURNING id`,
      [year, semester, current],
    );
  const insertStudent = async (no = '2026-0001') =>
    (
      await pool.query(
        `INSERT INTO students (student_no, first_name, last_name) VALUES ($1, 'Ana', 'Cruz') RETURNING id`,
        [no],
      )
    ).rows[0].id;
  const insertRecord = (studentId, termId, overrides = {}) => {
    const r = { ...goodRecord, ...overrides };
    return pool.query(
      `INSERT INTO student_records (student_id, term_id, attendance_rate, study_hours_week, prelim_grade,
         midterm_grade, quiz_avg, activity_avg, prev_gwa, participation)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [studentId, termId, ...Object.values(r)],
    );
  };

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
  });

  it('creates every table from the plan, plus the login session table', async () => {
    const { rows } = await pool.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'aralalert_test' ORDER BY tablename`,
    );
    expect(rows.map((r) => r.tablename)).toEqual(TABLES);
  });

  describe('users', () => {
    it('treats emails that differ only in capitals as the same email', async () => {
      await insertUser('Leo@School.edu');
      await expect(insertUser('leo@school.edu')).rejects.toThrow(/users_email_lower_key/);
    });

    it('accepts only the roles admin, adviser and student', async () => {
      await expect(insertUser('x@school.edu', 'teacher')).rejects.toThrow(/role/);
    });

    it('starts accounts active and without a forced password change', async () => {
      const { rows } = await pool.query(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ('a@b.c', 'x', 'A', 'admin') RETURNING is_active, must_change_password`,
      );
      expect(rows[0]).toEqual({ is_active: true, must_change_password: false });
    });
  });

  describe('terms and sections', () => {
    it('allows only one current term', async () => {
      await insertTerm('2026-2027', '1st', true);
      await expect(insertTerm('2026-2027', '2nd', true)).rejects.toThrow(/terms_one_current/);
    });

    it('rejects a school year that is not written like 2026-2027', async () => {
      await expect(insertTerm('2026', '1st')).rejects.toThrow(/school_year/);
    });

    it('rejects a semester other than 1st, 2nd or summer', async () => {
      await expect(insertTerm('2026-2027', '3rd')).rejects.toThrow(/semester/);
    });

    it('requires a subject on every section', async () => {
      const term = (await insertTerm()).rows[0].id;
      await expect(
        pool.query(
          `INSERT INTO sections (code, program, year_level, term_id)
           VALUES ('BSIT-3A', 'BSIT', 3, $1)`,
          [term],
        ),
      ).rejects.toThrow(/subject_code/);
    });

    it('does not repeat a section code and subject within one term', async () => {
      const term = (await insertTerm()).rows[0].id;
      const sql = `INSERT INTO sections (code, program, year_level, term_id, subject_code, subject_name)
                   VALUES ('BSIT-3A', 'BSIT', 3, $1, 'CC 316', 'Applications Development and Emerging Technologies')`;
      await pool.query(sql, [term]);
      await expect(pool.query(sql, [term])).rejects.toThrow(/sections_code_subject_term_key/);
    });

    it('allows the same section code twice in one term when the subjects differ', async () => {
      const term = (await insertTerm()).rows[0].id;
      const sql = `INSERT INTO sections (code, program, year_level, term_id, subject_code, subject_name)
                   VALUES ('BSIT-3A', 'BSIT', 3, $1, $2, $3)`;
      await pool.query(sql, [term, 'CC 316', 'Applications Development and Emerging Technologies']);
      await expect(
        pool.query(sql, [term, 'CS 101', 'Computer Programming 1']),
      ).resolves.toBeTruthy();
    });
  });

  describe('student records', () => {
    it('saves a record, and midterm_grade may be empty before midterms', async () => {
      const term = (await insertTerm()).rows[0].id;
      const student = await insertStudent();
      const { rows } = await insertRecord(student, term, { midterm_grade: null });
      expect(rows).toHaveLength(1);
    });

    it.each([
      ['attendance_rate', 101],
      ['attendance_rate', -1],
      ['study_hours_week', 41],
      ['prelim_grade', 0.5],
      ['prelim_grade', 5.5],
      ['quiz_avg', 101],
      ['prev_gwa', 6],
      ['participation', 11],
      ['participation', 0],
    ])('rejects %s = %s', async (column, value) => {
      const term = (await insertTerm()).rows[0].id;
      const student = await insertStudent();
      await expect(insertRecord(student, term, { [column]: value })).rejects.toThrow(
        new RegExp(column),
      );
    });

    it('keeps one record per student per term', async () => {
      const term = (await insertTerm()).rows[0].id;
      const student = await insertStudent();
      await insertRecord(student, term);
      await expect(insertRecord(student, term)).rejects.toThrow(
        /student_records_student_id_term_id_key/,
      );
    });

    it('is removed when its student is deleted', async () => {
      const term = (await insertTerm()).rows[0].id;
      const student = await insertStudent();
      await insertRecord(student, term);
      await pool.query('DELETE FROM students WHERE id = $1', [student]);
      const { rows } = await pool.query('SELECT count(*) AS n FROM student_records');
      expect(rows[0].n).toBe(0);
    });
  });

  describe('models and predictions', () => {
    const insertModel = (version, active) =>
      pool.query(
        `INSERT INTO model_versions (version, algorithm, params, metrics, feature_importance, confusion_matrix,
           model_json, preprocess_json, is_active)
         VALUES ($1, 'RandomForest', '{}', '{}', '[]', '[]', '{}', '{}', $2) RETURNING id`,
        [version, active],
      );

    it('allows only one active model version', async () => {
      await insertModel(1, true);
      await expect(insertModel(2, true)).rejects.toThrow(/model_versions_one_active/);
      await expect(insertModel(2, false)).resolves.toBeTruthy();
    });

    it('does not repeat a model version number', async () => {
      await insertModel(1, false);
      await expect(insertModel(1, false)).rejects.toThrow(/model_versions_version_key/);
    });

    it('stores a prediction and rejects a risk level that does not exist', async () => {
      const term = (await insertTerm()).rows[0].id;
      const student = await insertStudent();
      const record = (await insertRecord(student, term)).rows[0].id;
      const model = (await insertModel(1, true)).rows[0].id;
      const sql = `INSERT INTO predictions (student_id, record_id, model_version_id, risk_level, probabilities)
                   VALUES ($1, $2, $3, $4, '{"At-Risk":1}')`;
      await expect(pool.query(sql, [student, record, model, 'At-Risk'])).resolves.toBeTruthy();
      await expect(pool.query(sql, [student, record, model, 'Doomed'])).rejects.toThrow(
        /risk_level/,
      );
    });
  });

  describe('other tables', () => {
    it('limits intervention status to open, in progress or done', async () => {
      const student = await insertStudent();
      const sql = `INSERT INTO interventions (student_id, type, status) VALUES ($1, 'Peer tutoring', $2)`;
      await expect(pool.query(sql, [student, 'in progress'])).resolves.toBeTruthy();
      await expect(pool.query(sql, [student, 'stuck'])).rejects.toThrow(/status/);
    });

    it('starts a training job as queued and rejects an unknown status', async () => {
      await pool.query(`INSERT INTO training_jobs DEFAULT VALUES`);
      const { rows } = await pool.query('SELECT status FROM training_jobs');
      expect(rows[0].status).toBe('queued');
      await expect(
        pool.query(`INSERT INTO training_jobs (status) VALUES ('lost')`),
      ).rejects.toThrow(/status/);
    });

    it('keeps an audit entry after the user who caused it is deleted', async () => {
      const user = (await insertUser('gone@school.edu')).rows[0].id;
      await pool.query(`INSERT INTO audit_logs (user_id, action) VALUES ($1, 'login')`, [user]);
      await pool.query('DELETE FROM users WHERE id = $1', [user]);
      const { rows } = await pool.query('SELECT user_id FROM audit_logs');
      expect(rows).toEqual([{ user_id: null }]);
    });

    it('has the columns connect-pg-simple needs for login sessions', async () => {
      const { rows } = await pool.query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'aralalert_test' AND table_name = 'session' ORDER BY column_name`,
      );
      expect(rows.map((r) => r.column_name)).toEqual(['expire', 'sess', 'sid']);
    });
  });
});
