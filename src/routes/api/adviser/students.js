// One student for their adviser: the newest prediction with its reasons and
// actions, this term's inputs, and the results of earlier weeks.

import { Router } from 'express';
import { AppError } from '../../../middleware/errors.js';
import { FEATURES } from '../../../ml/config.js';

const MAX_ID = 2147483647; // the largest value an integer column holds

const notFound = () => new AppError(404, 'NOT_FOUND', 'This student is not in your sections.');

export function createStudentsRouter({ pool }) {
  const router = Router();

  // Another adviser's student answers exactly like one that does not exist.
  async function findStudent(param, adviserId) {
    const id = /^\d+$/.test(param) ? Number(param) : 0;
    if (id < 1 || id > MAX_ID) throw notFound();
    const { rows } = await pool.query(
      `SELECT s.id, s.student_no AS "studentNo", s.first_name AS "firstName",
              s.last_name AS "lastName", sec.code AS "sectionCode", sec.term_id AS "termId"
       FROM students s
       JOIN sections sec ON sec.id = s.section_id
       JOIN terms t ON t.id = sec.term_id AND t.is_current
       WHERE s.id = $1 AND sec.adviser_id = $2`,
      [id, adviserId],
    );
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  router.get('/students/:id', async (req, res) => {
    const { termId, ...student } = await findStudent(req.params.id, req.user.id);

    const record = (
      await pool.query('SELECT * FROM student_records WHERE student_id = $1 AND term_id = $2', [
        student.id,
        termId,
      ])
    ).rows[0];
    const inputs = FEATURES.map((f) => ({
      label: f.label,
      // numeric columns arrive as text
      value: record?.[f.name] === null || !record ? null : Number(record[f.name]),
      unit: f.unit,
    }));

    const { rows } = await pool.query(
      `SELECT risk_level, probabilities, top_factors, recommendations, low_confidence, created_at
       FROM predictions WHERE student_id = $1
       ORDER BY created_at DESC, id DESC`,
      [student.id],
    );
    const [newest, ...earlier] = rows;

    res.json({
      student,
      inputs,
      latest: newest
        ? {
            riskLevel: newest.risk_level,
            probabilities: newest.probabilities,
            topFactors: newest.top_factors,
            recommendations: newest.recommendations,
            lowConfidence: newest.low_confidence,
            scoredAt: newest.created_at,
          }
        : null,
      history: earlier.map((p) => ({
        scoredAt: p.created_at,
        riskLevel: p.risk_level,
        atRiskShare: p.probabilities['At-Risk'],
      })),
    });
  });

  return router;
}
