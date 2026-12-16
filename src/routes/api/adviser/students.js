// One student for their adviser: the newest prediction with its reasons and
// actions, this term's inputs, and the results of earlier weeks.

import { Router } from 'express';
import { FEATURES } from '../../../ml/config.js';
import { SUBJECT } from '../../../ml/subject.js';
import { actionText } from '../../../services/recommendations.js';
import { findOwnStudent } from './own-student.js';
import { reasonText } from '../../../ml/explain.js';

export function createStudentsRouter({ pool }) {
  const router = Router();

  router.get('/students/:id', async (req, res) => {
    const { termId, ...student } = await findOwnStudent(pool, req.params.id, req.user.id);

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
      subject: { code: SUBJECT.code, name: SUBJECT.name },
      student,
      inputs,
      latest: newest
        ? {
            riskLevel: newest.risk_level,
            probabilities: newest.probabilities,
            topFactors: newest.top_factors.map((r) => ({ ...r, text: reasonText(r) })),
            recommendations: newest.recommendations.map((r) => ({ ...r, text: actionText(r) })),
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
