// Fills an empty database so the system can be used and demonstrated:
//   - the admin account (password from ADMIN_INITIAL_PASSWORD, changed at first sign-in)
//   - demo advisers and a demo student (password from DEMO_PASSWORD)
//   - the current term, three sections, and 80 made-up students with this term's records
//   - the default model (see src/paths.js), stored whole in the database and marked active
//
// Safe to run again: anything that already exists is left alone. In particular
// an admin password that was changed is never reset. All the students are made
// up (no real grades; RA 10173), and the same ones come out every time.
//
// The one thing a re-run does change is the model: if the database was seeded when an older
// model was the default, the newer model becomes the active one and the demo students are
// scored with it too. The older model and its predictions stay as history, and the seed never
// goes back to an older model or replaces a newer one.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { generateDataset } from '../scripts/generate-dataset-v1.js';
import { checkPasswordRules, createPasswordService } from './auth/passwords.js';
import { withTransaction } from './db.js';
import { FEATURE_NAMES, LABEL_COLUMN, RISK_LEVELS } from './ml/config.js';
import { createRng, shuffle } from './ml/random.js';
import { loadModel } from './ml/predictor.js';
import { storeModel } from './services/models.js';
import { storePredictions } from './services/predictions.js';
import { scoreRecord } from './services/scoring.js';
import { SUBJECT } from './ml/subject.js';
import { DEFAULT_MODEL_FILE, ROOT_DIR } from './paths.js';

export const DEFAULT_ADMIN_EMAIL = 'admin@aralalert.test';
export const DEFAULT_DEMO_PASSWORD = 'AralAlert-Demo-2026';

const TERM = { schoolYear: '2026-2027', semester: '1st' };
const DEMO_DATA_SEED = 2027; // not the training seed (2026), so these are students the model never saw

const DEMO_ADVISERS = {
  adviser: { email: 'adviser@aralalert.test', fullName: 'Ana Reyes' },
  adviser2: { email: 'adviser2@aralalert.test', fullName: 'Ramon Villanueva' },
};
const DEMO_STUDENT = { email: 'student@aralalert.test', firstName: 'Juan', lastName: 'Dela Cruz' };

const SECTIONS = [
  { code: 'BSIT-3A', program: 'BSIT', yearLevel: 3, adviser: 'adviser', size: 28 },
  { code: 'BSIT-3B', program: 'BSIT', yearLevel: 3, adviser: 'adviser', size: 26 },
  { code: 'BSCS-2A', program: 'BSCS', yearLevel: 2, adviser: 'adviser2', size: 26 },
];

// Each class has a few high achievers, a large middle, and some who need help.
const RISK_MIX = { Excellent: 12, Good: 28, Average: 24, 'At-Risk': 16 };

export const FIRST_NAMES =
  `Maria Jose Ana Mark Angelica Paolo Kristine Miguel Jasmine Carlo Bianca Nicole Rafael Danica
Joshua Hannah Gabriel Patricia Christian Camille Daniel Sofia Vincent Isabel Adrian Katrina Francis Leah Ramon
Therese Dennis Michelle Albert Jocelyn Emmanuel Rhea Kenneth Lorraine Jericho Trisha Ian Marielle Joel Bea`.split(
    /\s+/,
  );
export const LAST_NAMES = [
  'Santos',
  'Reyes',
  'Garcia',
  'Ramos',
  'Mendoza',
  'Torres',
  'Flores',
  'Villanueva',
  'Bautista',
  'Aquino',
  'Castillo',
  'Navarro',
  'Domingo',
  'Salazar',
  'Pascual',
  'Fernandez',
  'Soriano',
  'Valdez',
  'Rivera',
  'Manalo',
  'Cruz',
  'Lopez',
  'Gonzales',
  'Aguilar',
  'Del Rosario',
  'Tolentino',
  'Evangelista',
  'Panganiban',
  'Dizon',
  'Hernandez',
  'Lim',
  'Tan',
  'Concepcion',
  'Macaraeg',
  'Mercado',
  'Ocampo',
  'Padilla',
  'De Guzman',
  'Esguerra',
];

// 80 made-up students: balanced generated rows, filtered down to RISK_MIX, with the
// first At-Risk one placed first (he becomes the demo student, who has something to show).
function pickRecords() {
  const rng = createRng(DEMO_DATA_SEED);
  const rows = generateDataset({ rows: 400, seed: DEMO_DATA_SEED });
  const seen = new Set();
  const picked = [];
  for (const level of RISK_LEVELS) {
    let left = RISK_MIX[level];
    for (const row of rows) {
      if (left === 0) break;
      const key = JSON.stringify(row);
      if (row[LABEL_COLUMN] !== level || seen.has(key)) continue;
      seen.add(key);
      picked.push(row);
      left--;
    }
  }
  const shuffled = shuffle(picked, rng);
  const first = shuffled.findIndex((row) => row[LABEL_COLUMN] === 'At-Risk');
  shuffled.unshift(...shuffled.splice(first, 1));
  return { records: shuffled, rng };
}

function makeStudents(records, rng) {
  const used = new Set([`${DEMO_STUDENT.firstName} ${DEMO_STUDENT.lastName}`]);
  const students = [];
  let index = 0;
  for (const section of SECTIONS) {
    const cohort = Number(TERM.schoolYear.slice(0, 4)) - section.yearLevel + 1;
    for (let i = 0; i < section.size; i++, index++) {
      let firstName = DEMO_STUDENT.firstName;
      let lastName = DEMO_STUDENT.lastName;
      if (index > 0) {
        do {
          firstName = FIRST_NAMES[rng.int(FIRST_NAMES.length)];
          lastName = LAST_NAMES[rng.int(LAST_NAMES.length)];
        } while (used.has(`${firstName} ${lastName}`));
        used.add(`${firstName} ${lastName}`);
      }
      students.push({
        studentNo: `${cohort}-${String(index + 1).padStart(4, '0')}`,
        firstName,
        lastName,
        sectionCode: section.code,
        record: Object.fromEntries(FEATURE_NAMES.map((name) => [name, records[index][name]])),
      });
    }
  }
  return students;
}

async function ensureUser(db, passwords, { email, fullName, role, password, mustChangePassword }) {
  const existing = await db.query('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
  if (existing.rows[0]) return { id: existing.rows[0].id, created: false };
  const { rows } = await db.query(
    `INSERT INTO users (email, password_hash, full_name, role, must_change_password)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [email, await passwords.hash(password), fullName, role, mustChangePassword],
  );
  return { id: rows[0].id, created: true };
}

async function resetPassword(db, userId, passwordHash) {
  await db.query(
    'UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1',
    [userId, passwordHash],
  );
  await db.query(`DELETE FROM session WHERE sess->>'userId' = $1::text`, [userId]);
}

function requirePassword(name, value, email) {
  if (!value) {
    throw new Error(`${name} is not set. Put it in .env (see .env.example) and run again.`);
  }
  const problem = checkPasswordRules(value, { email });
  if (problem) throw new Error(`${name} cannot be used: ${problem}`);
  // The example file's placeholder is public, so it must never become a real password.
  if (/^change-me/i.test(value)) {
    throw new Error(`${name} is still the placeholder from .env.example. Choose your own.`);
  }
}

// Makes the stored model the active one when the active model is an older version, and returns
// the version it replaced (null if nothing changed). It never replaces a newer or equal version.
async function activateIfNewer(db, id, version) {
  const { rows } = await db.query('SELECT id, version FROM model_versions WHERE is_active');
  const active = rows[0];
  if (!active || active.id === id || active.version >= version) return null;
  // Two steps: only one model can be active at a time.
  await db.query('UPDATE model_versions SET is_active = false WHERE id = $1', [active.id]);
  await db.query('UPDATE model_versions SET is_active = true WHERE id = $1', [id]);
  return active.version;
}

export async function seed(
  pool,
  {
    adminEmail = DEFAULT_ADMIN_EMAIL,
    adminPassword,
    demoPassword = DEFAULT_DEMO_PASSWORD,
    includeDemo = true,
    resetDemoPasswords = false,
    bcryptCost = 12,
    modelPath = path.join(ROOT_DIR, DEFAULT_MODEL_FILE),
  } = {},
) {
  if (resetDemoPasswords && !includeDemo) {
    throw new Error('--reset-demo-passwords cannot be used with --no-demo.');
  }
  const passwords = createPasswordService({ cost: bcryptCost });
  const email = adminEmail.trim().toLowerCase();
  const bundle = JSON.parse(await readFile(modelPath, 'utf8'));

  // One transaction: if anything is wrong, nothing is written.
  return withTransaction(pool, async (db) => {
    const summary = {
      admin: 'exists',
      demoUsers: 0,
      demoPasswordsReset: 0,
      term: 'exists',
      sections: 0,
      students: 0,
      predictions: 0,
      model: 'exists',
      modelVersion: bundle.version,
      modelSwitchedFrom: null, // the version that was active until this run, if this run replaced it
    };

    // ---- the model (stored first: the demo students are scored with it)
    const stored = await storeModel(db, bundle);
    if (stored.created) summary.model = 'created';
    summary.modelSwitchedFrom = await activateIfNewer(db, stored.id, bundle.version);

    // ---- accounts
    const adminExists =
      (await db.query('SELECT 1 FROM users WHERE lower(email) = $1', [email])).rowCount > 0;
    if (!adminExists) requirePassword('ADMIN_INITIAL_PASSWORD', adminPassword, email);
    if (includeDemo) requirePassword('DEMO_PASSWORD', demoPassword);

    const admin = await ensureUser(db, passwords, {
      email,
      fullName: 'AralAlert Admin',
      role: 'admin',
      password: adminPassword,
      mustChangePassword: true,
    });
    if (admin.created) summary.admin = 'created';

    // ---- term
    const termInsert = await db.query(
      `INSERT INTO terms (school_year, semester, is_current)
       SELECT $1, $2, NOT EXISTS (SELECT 1 FROM terms WHERE is_current)
       ON CONFLICT (school_year, semester) DO NOTHING`,
      [TERM.schoolYear, TERM.semester],
    );
    if (termInsert.rowCount > 0) summary.term = 'created';
    const termId = (
      await db.query('SELECT id FROM terms WHERE school_year = $1 AND semester = $2', [
        TERM.schoolYear,
        TERM.semester,
      ])
    ).rows[0].id;

    // ---- demo people, sections, students
    if (includeDemo) {
      // The seed leaves existing accounts alone. Only when asked does it put the
      // current DEMO_PASSWORD on the demo accounts (and sign them out).
      const demoHash = resetDemoPasswords ? await passwords.hash(demoPassword) : null;
      const demoAccount = async (account) => {
        const user = await ensureUser(db, passwords, {
          ...account,
          password: demoPassword,
          mustChangePassword: false,
        });
        if (user.created) summary.demoUsers++;
        else if (resetDemoPasswords) {
          await resetPassword(db, user.id, demoHash);
          summary.demoPasswordsReset++;
        }
        return user;
      };

      const adviserIds = {};
      for (const [key, adviser] of Object.entries(DEMO_ADVISERS)) {
        adviserIds[key] = (await demoAccount({ ...adviser, role: 'adviser' })).id;
      }
      const studentUser = await demoAccount({
        email: DEMO_STUDENT.email,
        fullName: `${DEMO_STUDENT.firstName} ${DEMO_STUDENT.lastName}`,
        role: 'student',
      });

      const sectionIds = {};
      for (const section of SECTIONS) {
        const inserted = await db.query(
          `INSERT INTO sections (code, program, year_level, term_id, adviser_id, subject_code, subject_name)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (code, subject_code, term_id) DO NOTHING`,
          [
            section.code,
            section.program,
            section.yearLevel,
            termId,
            adviserIds[section.adviser],
            SUBJECT.code,
            SUBJECT.name,
          ],
        );
        summary.sections += inserted.rowCount;
        sectionIds[section.code] = (
          await db.query(
            'SELECT id FROM sections WHERE code = $1 AND subject_code = $2 AND term_id = $3',
            [section.code, SUBJECT.code, termId],
          )
        ).rows[0].id;
      }

      const { records, rng } = pickRecords();
      const students = makeStudents(records, rng);
      const inserted = await db.query(
        `INSERT INTO students (student_no, first_name, last_name, section_id, user_id)
         SELECT t.student_no, t.first_name, t.last_name, t.section_id, t.user_id
         FROM jsonb_to_recordset($1::jsonb)
           AS t(student_no text, first_name text, last_name text, section_id int, user_id int)
         ON CONFLICT (student_no) DO NOTHING`,
        [
          JSON.stringify(
            students.map((s, i) => ({
              student_no: s.studentNo,
              first_name: s.firstName,
              last_name: s.lastName,
              section_id: sectionIds[s.sectionCode],
              user_id: i === 0 ? studentUser.id : null,
            })),
          ),
        ],
      );
      summary.students = inserted.rowCount;

      const ids = (
        await db.query('SELECT id, student_no FROM students WHERE student_no = ANY($1)', [
          students.map((s) => s.studentNo),
        ])
      ).rows;
      const idByNo = new Map(ids.map((row) => [row.student_no, row.id]));
      await db.query(
        `INSERT INTO student_records (student_id, term_id, attendance_rate, study_hours_week, prelim_grade,
           midterm_grade, quiz_avg, activity_avg, prev_gwa, participation)
         SELECT t.student_id, $2, t.attendance_rate, t.study_hours_week, t.prelim_grade, t.midterm_grade,
                t.quiz_avg, t.activity_avg, t.prev_gwa, t.participation
         FROM jsonb_to_recordset($1::jsonb)
           AS t(student_id int, attendance_rate numeric, study_hours_week numeric, prelim_grade numeric,
                midterm_grade numeric, quiz_avg numeric, activity_avg numeric, prev_gwa numeric,
                participation smallint)
         ON CONFLICT (student_id, term_id) DO NOTHING`,
        [
          JSON.stringify(
            students.map((s) => ({ student_id: idByNo.get(s.studentNo), ...s.record })),
          ),
          termId,
        ],
      );

      // Every demo record gets a scored prediction, so the worklist has something to show.
      // When the model is the active one, a record also needs a prediction from it, so a database
      // seeded under an older model shows the new model's results. A model that is not active
      // only scores records that have no prediction at all.
      const model = loadModel(bundle);
      const isActive = (
        await db.query('SELECT is_active FROM model_versions WHERE id = $1', [stored.id])
      ).rows[0].is_active;
      const unscored = await db.query(
        `SELECT r.id AS record_id, r.student_id, ${FEATURE_NAMES.map((n) => `r.${n}`).join(', ')}
         FROM student_records r
         WHERE r.term_id = $1 AND r.student_id = ANY($2::int[])
           AND NOT EXISTS (
             SELECT 1 FROM predictions p
             WHERE p.record_id = r.id AND ($3::int IS NULL OR p.model_version_id = $3)
           )
         ORDER BY r.id`,
        [termId, [...idByNo.values()], isActive ? stored.id : null],
      );
      summary.predictions = await storePredictions(
        db,
        unscored.rows.map((row) => ({
          studentId: row.student_id,
          recordId: row.record_id,
          scored: scoreRecord(model, row),
        })),
        { modelVersionId: stored.id },
      );
    }

    return summary;
  });
}
