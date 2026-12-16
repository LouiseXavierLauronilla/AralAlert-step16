// The weekly worklist: every student in the adviser's sections this term with
// their newest prediction, the ones who need help first. The answer also names the
// subject the predictions are for.

import { Router } from 'express';
import { RISK_LEVELS } from '../../../ml/config.js';
import { reasonText } from '../../../ml/explain.js';
import { SUBJECT } from '../../../ml/subject.js';
import { actionText } from '../../../services/recommendations.js';

const BORDERLINE_GAP = 0.1;

export function movedDirection(current, previous) {
  if (!current || !previous) return 'none';
  const curIdx = RISK_LEVELS.indexOf(current);
  const prevIdx = RISK_LEVELS.indexOf(previous);
  if (curIdx === -1 || prevIdx === -1) return 'none';
  if (curIdx < prevIdx) return 'better';
  if (curIdx > prevIdx) return 'worse';
  return 'same';
}

export function isBorderline(probabilities) {
  if (!probabilities || typeof probabilities !== 'object') return false;
  const shares = Object.values(probabilities)
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => b - a);
  if (shares.length < 2) return false;
  // Tolerance covers binary float drift like 0.55 - 0.45 === 0.10000000000000009.
  return shares[0] - shares[1] <= BORDERLINE_GAP + 1e-9;
}

// Students with no prediction yet go last (level is NULL). Inside one level the
// higher At-Risk share comes first.
const WORKLIST_SQL = `
  SELECT s.id, s.student_no, s.first_name, s.last_name, sec.code AS section_code,
         p.risk_level, p.probabilities, p.top_factors, p.recommendations, p.low_confidence,
         p.created_at, prev.risk_level AS previous_risk_level
  FROM students s
  JOIN sections sec ON sec.id = s.section_id
  JOIN terms t ON t.id = sec.term_id AND t.is_current
  LEFT JOIN LATERAL (
    SELECT * FROM predictions
    WHERE student_id = s.id
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  ) p ON true
  LEFT JOIN LATERAL (
    SELECT risk_level FROM predictions
    WHERE student_id = s.id AND model_version_id = p.model_version_id
    ORDER BY created_at DESC, id DESC
    OFFSET 1 LIMIT 1
  ) prev ON true
  WHERE sec.adviser_id = $1
  ORDER BY array_position(ARRAY['At-Risk', 'Average', 'Good', 'Excellent'], p.risk_level) NULLS LAST,
           (p.probabilities->>'At-Risk')::numeric DESC NULLS LAST,
           s.last_name, s.first_name`;

const toRow = (row) => ({
  id: row.id,
  studentNo: row.student_no,
  firstName: row.first_name,
  lastName: row.last_name,
  sectionCode: row.section_code,
  riskLevel: row.risk_level,
  atRiskShare: row.probabilities?.['At-Risk'] ?? null,
  moved: movedDirection(row.risk_level, row.previous_risk_level),
  borderline: isBorderline(row.probabilities),
  topReason: row.top_factors?.[0] ? reasonText(row.top_factors[0]) : null,
  action: row.recommendations?.[0] ? actionText(row.recommendations[0]) : null,
  lowConfidence: row.low_confidence ?? false,
  scoredAt: row.created_at,
});

export function createWorklistRouter({ pool }) {
  const router = Router();

  router.get('/worklist', async (req, res) => {
    const { rows } = await pool.query(WORKLIST_SQL, [req.user.id]);
    res.json({ subject: { code: SUBJECT.code, name: SUBJECT.name }, students: rows.map(toRow) });
  });

  return router;
}
