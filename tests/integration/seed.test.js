import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPasswordService } from '../../src/auth/passwords.js';
import { RISK_LEVELS } from '../../src/ml/config.js';
import { loadModel } from '../../src/ml/predictor.js';
import { SUBJECT } from '../../src/ml/subject.js';
import { ROOT_DIR } from '../../src/paths.js';
import { seed } from '../../src/seed.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';

const passwords = createPasswordService({ cost: 4 });
const ADMIN_PASSWORD = 'admin starting password';
const DEMO_PASSWORD = 'demo starting password';
const MODEL_V1 = path.join(ROOT_DIR, 'models', 'model-v1.json');
const options = {
  adminEmail: 'Admin@AralAlert.test',
  adminPassword: ADMIN_PASSWORD,
  demoPassword: DEMO_PASSWORD,
  bcryptCost: 4,
};

describe.skipIf(!hasTestDb)('seed', () => {
  let pool;

  const count = async (table) => (await pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n;
  const userByEmail = async (email) =>
    (await pool.query('SELECT * FROM users WHERE email = $1', [email])).rows[0];

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
  });

  describe('the admin account', () => {
    it('is created with the starting password, which must be changed at first sign-in', async () => {
      await seed(pool, options);
      const admin = await userByEmail('admin@aralalert.test');
      expect(admin).toMatchObject({ role: 'admin', is_active: true, must_change_password: true });
      expect(await passwords.verify(ADMIN_PASSWORD, admin.password_hash)).toBe(true);
    });

    it.each([
      ['missing', undefined, /ADMIN_INITIAL_PASSWORD/],
      ['too short', 'short', /at least 10/],
      ['the placeholder from .env.example', 'change-me', /at least 10/],
      ['the longer placeholder from .env.example', 'change-me-to-something-long', /placeholder/],
    ])(
      'refuses to create it when the password is %s, and writes nothing',
      async (name, pw, msg) => {
        await expect(seed(pool, { ...options, adminPassword: pw })).rejects.toThrow(msg);
        expect(await count('users')).toBe(0);
        expect(await count('terms')).toBe(0);
      },
    );

    it('does not need a password again once the admin exists, and never resets a changed one', async () => {
      await seed(pool, options);
      await pool.query(
        `UPDATE users SET password_hash = 'changed-by-the-admin' WHERE role = 'admin'`,
      );
      await seed(pool, { ...options, adminPassword: undefined });
      expect((await userByEmail('admin@aralalert.test')).password_hash).toBe(
        'changed-by-the-admin',
      );
    });
  });

  describe('demo accounts', () => {
    it('creates two advisers and a student who can sign in with the demo password', async () => {
      await seed(pool, options);
      for (const [email, role] of [
        ['adviser@aralalert.test', 'adviser'],
        ['adviser2@aralalert.test', 'adviser'],
        ['student@aralalert.test', 'student'],
      ]) {
        const user = await userByEmail(email);
        expect(user, email).toMatchObject({ role, is_active: true, must_change_password: false });
        expect(await passwords.verify(DEMO_PASSWORD, user.password_hash)).toBe(true);
      }
    });

    it('keeps the password an existing demo account already has', async () => {
      await seed(pool, options);
      const summary = await seed(pool, { ...options, demoPassword: 'a different demo password' });
      const user = await userByEmail('adviser@aralalert.test');
      expect(await passwords.verify(DEMO_PASSWORD, user.password_hash)).toBe(true);
      expect(summary.demoPasswordsReset).toBe(0);
    });

    it('sets the new demo password on the demo accounts when resetDemoPasswords is on', async () => {
      await seed(pool, options);
      const newPassword = 'my own demo password';
      await pool.query(`UPDATE users SET must_change_password = true WHERE role = 'adviser'`);

      const summary = await seed(pool, {
        ...options,
        adminPassword: 'not used for an existing admin',
        demoPassword: newPassword,
        resetDemoPasswords: true,
      });

      expect(summary.demoPasswordsReset).toBe(3);
      for (const email of [
        'adviser@aralalert.test',
        'adviser2@aralalert.test',
        'student@aralalert.test',
      ]) {
        const user = await userByEmail(email);
        expect(await passwords.verify(newPassword, user.password_hash), email).toBe(true);
        expect(user.must_change_password, email).toBe(false);
      }
      const admin = await userByEmail('admin@aralalert.test');
      expect(await passwords.verify(ADMIN_PASSWORD, admin.password_hash)).toBe(true);
    });

    it('signs the demo accounts out when their password is reset, and nobody else', async () => {
      await seed(pool, options);
      const adviser = await userByEmail('adviser@aralalert.test');
      const admin = await userByEmail('admin@aralalert.test');
      for (const [sid, userId] of [
        ['adviser-session', adviser.id],
        ['admin-session', admin.id],
      ]) {
        await pool.query(
          `INSERT INTO session (sid, sess, expire) VALUES ($1, $2, now() + interval '1 day')`,
          [sid, JSON.stringify({ userId })],
        );
      }

      await seed(pool, { ...options, resetDemoPasswords: true });

      const left = (await pool.query('SELECT sid FROM session')).rows.map((row) => row.sid);
      expect(left).toEqual(['admin-session']);
    });

    it('refuses to reset demo passwords when the demo accounts are left out', async () => {
      await expect(
        seed(pool, { ...options, includeDemo: false, resetDemoPasswords: true }),
      ).rejects.toThrow(/demo/i);
    });

    it('can be left out', async () => {
      const summary = await seed(pool, { ...options, includeDemo: false });
      expect(await count('users')).toBe(1);
      expect(await count('students')).toBe(0);
      expect(await count('sections')).toBe(0);
      expect(summary.students).toBe(0);
      expect(await count('model_versions')).toBe(1);
    });
  });

  describe('term, sections and students', () => {
    it('makes 2026-2027 1st semester the current term', async () => {
      await seed(pool, options);
      const { rows } = await pool.query('SELECT school_year, semester, is_current FROM terms');
      expect(rows).toEqual([{ school_year: '2026-2027', semester: '1st', is_current: true }]);
    });

    it('does not take the current-term mark from a term that already has it', async () => {
      await pool.query(
        `INSERT INTO terms (school_year, semester, is_current) VALUES ('2027-2028', '1st', true)`,
      );
      await seed(pool, options);
      const { rows } = await pool.query('SELECT school_year FROM terms WHERE is_current');
      expect(rows).toEqual([{ school_year: '2027-2028' }]);
    });

    it('makes three sections, each with an adviser', async () => {
      await seed(pool, options);
      const { rows } = await pool.query(
        `SELECT s.code, s.year_level, s.subject_code, s.subject_name, u.email,
                (SELECT count(*) FROM students WHERE section_id = s.id) AS students
         FROM sections s JOIN users u ON u.id = s.adviser_id ORDER BY s.code`,
      );
      expect(rows).toEqual([
        {
          code: 'BSCS-2A',
          year_level: 2,
          subject_code: SUBJECT.code,
          subject_name: SUBJECT.name,
          email: 'adviser2@aralalert.test',
          students: 26,
        },
        {
          code: 'BSIT-3A',
          year_level: 3,
          subject_code: SUBJECT.code,
          subject_name: SUBJECT.name,
          email: 'adviser@aralalert.test',
          students: 28,
        },
        {
          code: 'BSIT-3B',
          year_level: 3,
          subject_code: SUBJECT.code,
          subject_name: SUBJECT.name,
          email: 'adviser@aralalert.test',
          students: 26,
        },
      ]);
    });

    it('makes 80 made-up students with different numbers and names, each with a record this term', async () => {
      const summary = await seed(pool, options);
      expect(summary.students).toBe(80);
      expect(await count('students')).toBe(80);
      expect(await count('student_records')).toBe(80);
      const { rows } = await pool.query(
        `SELECT count(DISTINCT student_no) AS numbers, count(DISTINCT first_name || ' ' || last_name) AS names FROM students`,
      );
      expect(rows[0]).toEqual({ numbers: 80, names: 80 });
      const orphans = await pool.query(
        `SELECT count(*) AS n FROM students s
         WHERE NOT EXISTS (SELECT 1 FROM student_records r JOIN terms t ON t.id = r.term_id
                           WHERE r.student_id = s.id AND t.school_year = '2026-2027' AND t.semester = '1st')`,
      );
      expect(orphans.rows[0].n).toBe(0);
    });

    it('leaves some midterm grades empty, as in real early-term data, but not most', async () => {
      await seed(pool, options);
      const { rows } = await pool.query(
        'SELECT count(*) FILTER (WHERE midterm_grade IS NULL) AS missing FROM student_records',
      );
      expect(rows[0].missing).toBeGreaterThan(0);
      expect(rows[0].missing).toBeLessThan(25);
    });

    it('links the demo student account to a student who is At-Risk, so the demo has something to show', async () => {
      await seed(pool, options);
      const { rows } = await pool.query(
        `SELECT s.first_name, s.last_name, r.* FROM students s
         JOIN users u ON u.id = s.user_id JOIN student_records r ON r.student_id = s.id
         WHERE u.email = 'student@aralalert.test'`,
      );
      expect(rows).toHaveLength(1);
      expect(`${rows[0].first_name} ${rows[0].last_name}`).toBe('Juan Dela Cruz');
      const model = loadModel(
        (await pool.query('SELECT model_json FROM model_versions')).rows[0].model_json,
      );
      expect(model.predict(rows[0]).riskLevel).toBe('At-Risk');
    });

    it('gives the same students every time', async () => {
      await seed(pool, options);
      const first = (
        await pool.query(
          'SELECT student_no, first_name, last_name FROM students ORDER BY student_no',
        )
      ).rows;
      await resetData(pool);
      await seed(pool, options);
      const second = (
        await pool.query(
          'SELECT student_no, first_name, last_name FROM students ORDER BY student_no',
        )
      ).rows;
      expect(second).toEqual(first);
    });

    it('covers every risk level, so the dashboards have something to show', async () => {
      await seed(pool, options);
      const model = loadModel(
        (await pool.query('SELECT model_json FROM model_versions')).rows[0].model_json,
      );
      const { rows } = await pool.query('SELECT * FROM student_records');
      const seen = new Set(rows.map((r) => model.predict(r).riskLevel));
      expect([...seen].sort()).toEqual([...RISK_LEVELS].sort());
    });
  });

  describe('the model', () => {
    const activeVersions = async () =>
      (await pool.query('SELECT version FROM model_versions WHERE is_active')).rows;

    it('is version 2, stored whole, active, with its report numbers, and loads again', async () => {
      const summary = await seed(pool, options);
      expect(summary).toMatchObject({ model: 'created', modelVersion: 2, modelSwitchedFrom: null });
      const { rows } = await pool.query('SELECT * FROM model_versions');
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row).toMatchObject({
        version: 2,
        algorithm: 'RandomForest',
        is_active: true,
        dataset_name: 'synthetic-cc316-v2.csv',
        n_rows: 2000,
      });
      expect(row.dataset_checksum).toMatch(/^[0-9a-f]{64}$/);
      expect(row.metrics.test.macroF1).toBeGreaterThan(0.7);
      expect(row.confusion_matrix).toHaveLength(4);
      expect(row.feature_importance).toHaveLength(8);
      expect(row.params).toMatchObject({ nEstimators: 50 });
      expect(row.preprocess_json).toHaveProperty('medians');
      const model = loadModel(row.model_json);
      expect(model.version).toBe(2);
      expect(row.model_json.subject.code).toBe('CC 316');
    });

    it('does not become active when a newer version already is', async () => {
      await pool.query(
        `INSERT INTO model_versions (version, algorithm, params, metrics, feature_importance, confusion_matrix,
           model_json, preprocess_json, is_active)
         VALUES (7, 'RandomForest', '{}', '{}', '[]', '[]', '{}', '{}', true)`,
      );
      const summary = await seed(pool, options);
      expect(await activeVersions()).toEqual([{ version: 7 }]);
      expect(summary.modelSwitchedFrom).toBeNull();
    });

    it('takes over from an older active model, so a database seeded with v1 ends up on v2', async () => {
      await seed(pool, { ...options, modelPath: MODEL_V1 });
      expect(await activeVersions()).toEqual([{ version: 1 }]);

      const summary = await seed(pool, options);
      expect(await activeVersions()).toEqual([{ version: 2 }]);
      expect(summary).toMatchObject({ model: 'created', modelVersion: 2, modelSwitchedFrom: 1 });
      // v1 stays stored, because earlier predictions point at it.
      expect(await count('model_versions')).toBe(2);
    });

    it('does not switch again the next time', async () => {
      await seed(pool, { ...options, modelPath: MODEL_V1 });
      await seed(pool, options);
      const again = await seed(pool, options);
      expect(again).toMatchObject({ model: 'exists', modelSwitchedFrom: null });
      expect(await activeVersions()).toEqual([{ version: 2 }]);
    });

    it('never goes back to an older model', async () => {
      await seed(pool, options);
      const summary = await seed(pool, { ...options, modelPath: MODEL_V1 });
      expect(await activeVersions()).toEqual([{ version: 2 }]);
      expect(summary.modelSwitchedFrom).toBeNull();
    });
  });

  describe('running it again', () => {
    it('adds nothing and says so', async () => {
      const first = await seed(pool, options);
      expect(first).toMatchObject({ admin: 'created', students: 80, model: 'created' });
      const before = await Promise.all(
        ['users', 'terms', 'sections', 'students', 'student_records', 'model_versions'].map(count),
      );

      const second = await seed(pool, options);
      expect(second).toMatchObject({ admin: 'exists', students: 0, model: 'exists' });
      const after = await Promise.all(
        ['users', 'terms', 'sections', 'students', 'student_records', 'model_versions'].map(count),
      );
      expect(after).toEqual(before);
    });
  });
});
