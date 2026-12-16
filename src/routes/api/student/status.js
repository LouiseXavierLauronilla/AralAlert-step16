// GET /api/student/status: what this student may see on "My status".
//
// The student is found by students.user_id = the signed-in account. There is no
// student id in the address, so one student cannot open another. The reply is
// built by studentStatus(), which keeps follow-up notes, vote shares and extra
// adviser fields out.

import { Router } from 'express';
import { AppError } from '../../../middleware/errors.js';
import {
  NO_PREDICTION_MESSAGE,
  UNLINKED_MESSAGE,
  studentStatus,
} from '../../../services/student-advice.js';

const STATUS_SQL = `
  SELECT p.risk_level, p.top_factors,
         r.attendance_rate, r.prelim_grade, r.midterm_grade, r.quiz_avg, r.activity_avg
  FROM students s
  LEFT JOIN LATERAL (
    SELECT risk_level, top_factors, record_id
    FROM predictions
    WHERE student_id = s.id
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  ) p ON true
  LEFT JOIN student_records r ON r.id = p.record_id
  WHERE s.user_id = $1`;

export function createStudentStatusRouter({ pool }) {
  const router = Router();

  router.get('/status', async (req, res) => {
    const row = (await pool.query(STATUS_SQL, [req.user.id])).rows[0];
    if (!row) throw new AppError(404, 'NOT_LINKED', UNLINKED_MESSAGE);
    if (!row.risk_level) throw new AppError(404, 'NO_PREDICTION', NO_PREDICTION_MESSAGE);

    res.json(
      studentStatus({
        riskLevel: row.risk_level,
        topFactors: row.top_factors,
        record: row,
      }),
    );
  });

  return router;
}
