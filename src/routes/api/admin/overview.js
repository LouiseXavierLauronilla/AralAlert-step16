// The admin's dashboard: totals only. No query here selects a student's name or number.

import { Router } from 'express';
import { SUBJECT } from '../../../ml/subject.js';
import { RISK_LEVELS } from '../../../ml/config.js';
import { ROLES } from '../../../auth/roles.js';

const ACCOUNTS_SQL = `
  SELECT role,
         count(*) FILTER (WHERE is_active)::int AS active,
         count(*) FILTER (WHERE NOT is_active)::int AS inactive,
         count(*) FILTER (WHERE is_active AND must_change_password)::int AS temporary
  FROM users
  GROUP BY role`;

// Student accounts that can sign in but are not linked to a class record, so the student
// has nothing to see. Accounts made before linking existed are these. A count only.
const UNLINKED_SQL = `
  SELECT count(*)::int AS unlinked
  FROM users u
  WHERE u.role = 'student' AND u.is_active
    AND NOT EXISTS (SELECT 1 FROM students s WHERE s.user_id = u.id)`;

const SECTIONS_SQL = `
  SELECT sec.code, u.full_name AS adviser, count(s.id)::int AS students
  FROM sections sec
  JOIN terms t ON t.id = sec.term_id AND t.is_current
  LEFT JOIN users u ON u.id = sec.adviser_id
  LEFT JOIN students s ON s.section_id = sec.id
  GROUP BY sec.id, u.full_name
  ORDER BY sec.code`;

// The same "newest prediction of this term's students" rule as the adviser worklist,
// so the admin's numbers match what advisers see.
const RISK_SQL = `
  SELECT p.risk_level, count(*)::int AS students
  FROM students s
  JOIN sections sec ON sec.id = s.section_id
  JOIN terms t ON t.id = sec.term_id AND t.is_current
  LEFT JOIN LATERAL (
    SELECT risk_level FROM predictions
    WHERE student_id = s.id
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  ) p ON true
  GROUP BY p.risk_level`;

// Only the one key needed from model_json; the rest of it is the whole forest.
const MODEL_SQL = `
  SELECT version, algorithm, dataset_name, n_rows, model_json->>'trainedAt' AS trained_at
  FROM model_versions
  WHERE is_active`;

function accountTotals(rows, unlinkedStudents) {
  const totals = Object.fromEntries(ROLES.map((role) => [role, { active: 0, inactive: 0 }]));
  let tempPassword = 0;
  for (const row of rows) {
    totals[row.role] = { active: row.active, inactive: row.inactive };
    tempPassword += row.temporary;
  }
  return { ...totals, tempPassword, unlinkedStudents };
}

function riskTotals(rows) {
  const totals = Object.fromEntries(RISK_LEVELS.map((level) => [level, 0]));
  totals.notScored = 0;
  for (const row of rows) totals[row.risk_level ?? 'notScored'] = row.students;
  return totals;
}

const modelCard = (row) => ({
  version: row.version,
  algorithm: row.algorithm,
  trainedAt: row.trained_at,
  synthetic: row.dataset_name.startsWith('synthetic'), // same rule as the model report
  rows: row.n_rows,
});

export function createOverviewRouter({ pool }) {
  const router = Router();

  router.get('/overview', async (req, res) => {
    const [accounts, unlinked, terms, sections, risk, models] = await Promise.all(
      [
        ACCOUNTS_SQL,
        UNLINKED_SQL,
        'SELECT school_year, semester FROM terms WHERE is_current',
        SECTIONS_SQL,
        RISK_SQL,
        MODEL_SQL,
      ].map(async (sql) => (await pool.query(sql)).rows),
    );

    res.json({
      subject: { code: SUBJECT.code, name: SUBJECT.name },
      accounts: accountTotals(accounts, unlinked[0].unlinked),
      term: terms[0] ? { schoolYear: terms[0].school_year, semester: terms[0].semester } : null,
      sections,
      risk: riskTotals(risk),
      model: models[0] ? modelCard(models[0]) : null,
    });
  });

  return router;
}
