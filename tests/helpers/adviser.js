// Puts a class into the test database directly, so a test can choose each student's result.

import { SUBJECT } from '../../src/ml/subject.js';
import { insertActiveModel } from './model.js';

export async function insertTerm(pool, { schoolYear = '2026-2027', isCurrent = true } = {}) {
  const { rows } = await pool.query(
    `INSERT INTO terms (school_year, semester, is_current) VALUES ($1, '1st', $2) RETURNING id`,
    [schoolYear, isCurrent],
  );
  return rows[0].id;
}

export async function insertSection(pool, { code, adviserId, termId }) {
  const { rows } = await pool.query(
    `INSERT INTO sections (code, program, year_level, term_id, adviser_id, subject_code, subject_name)
     VALUES ($1, 'BSIT', 3, $2, $3, $4, $5) RETURNING id`,
    [code, termId, adviserId, SUBJECT.code, SUBJECT.name],
  );
  return rows[0].id;
}

let nextNo = 0;

export async function insertStudent(pool, { sectionId, termId, lastName = 'Santos' }) {
  nextNo++;
  const { rows } = await pool.query(
    `INSERT INTO students (student_no, first_name, last_name, section_id)
     VALUES ($1, 'Ana', $2, $3) RETURNING id`,
    [`2024-${String(nextNo).padStart(4, '0')}`, lastName, sectionId],
  );
  const id = rows[0].id;
  const record = await pool.query(
    `INSERT INTO student_records (student_id, term_id, attendance_rate, study_hours_week, prelim_grade,
       midterm_grade, quiz_avg, activity_avg, prev_gwa, participation)
     VALUES ($1, $2, 62.5, 4, 3.25, NULL, 61, 70, 3, 4) RETURNING id`,
    [id, termId],
  );
  return { id, recordId: record.rows[0].id };
}

export async function insertPrediction(
  pool,
  student,
  {
    riskLevel,
    atRisk = 0.1,
    probabilities,
    modelVersionId,
    factors = [],
    actions = [],
    lowConfidence = false,
    createdAt,
  },
) {
  const model = modelVersionId ? { id: modelVersionId } : await insertActiveModel(pool);
  const probs = probabilities ?? { Excellent: 0, Good: 0, Average: 1 - atRisk, 'At-Risk': atRisk };
  await pool.query(
    `INSERT INTO predictions (student_id, record_id, model_version_id, risk_level, probabilities,
       top_factors, recommendations, low_confidence, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9::timestamptz, now()))`,
    [
      student.id,
      student.recordId,
      model.id,
      riskLevel,
      JSON.stringify(probs),
      JSON.stringify(
        factors.map((f) => (typeof f === 'string' ? { feature: 'attendance_rate', text: f } : f)),
      ),
      JSON.stringify(actions.map((a) => (typeof a === 'string' ? { feature: null, text: a } : a))),
      lowConfidence,
      createdAt ?? null,
    ],
  );
}
