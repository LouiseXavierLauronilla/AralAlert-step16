// The follow-up log of one student: what the adviser did or plans to do. Notes
// are kept in the interventions table, so they stay when new scores arrive.

import { Router } from 'express';
import { z } from 'zod';
import { parseBody } from '../../../middleware/validate.js';
import { INTERVENTION_TYPES } from '../../../services/recommendations.js';
import { findOwnStudent, notFound, parseId } from './own-student.js';

const STATUSES = ['open', 'in progress', 'done'];
const DEFAULT_TYPE = 'follow-up';
const MAX_NOTE = 2000;

// Rejects dates such as 30 February, which would otherwise roll over to March.
function isRealDate(text) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

const status = z.enum(STATUSES, { error: 'Choose a status.' });

const newSchema = z.object({
  notes: z
    .string({ error: 'Write a note.' })
    .trim()
    .min(1, 'Write a note.')
    .max(MAX_NOTE, 'Use 2,000 characters or fewer.')
    // PostgreSQL text cannot hold a zero byte.
    .refine((text) => !text.includes('\0'), 'The note has a character that cannot be saved.'),
  status: status.default('open'),
  followUpDate: z
    .string({ error: 'Enter a real date.' })
    .refine((text) => text === '' || isRealDate(text), 'Enter a real date.')
    .optional()
    .transform((text) => text || null),
  type: z
    .enum([DEFAULT_TYPE, ...INTERVENTION_TYPES], { error: 'Choose a type from the list.' })
    .default(DEFAULT_TYPE),
});

const statusSchema = z.object({ status });

// The date is turned into text by the database, so no time zone can move it.
const SELECT = `
  SELECT i.id, i.type, i.notes, i.status, to_char(i.follow_up_date, 'YYYY-MM-DD') AS "followUpDate",
         i.created_at AS "createdAt", u.full_name AS author
  FROM interventions i
  LEFT JOIN users u ON u.id = i.adviser_id`;

export function createFollowupsRouter({ pool, audit }) {
  const router = Router();
  const path = '/students/:id/followups';

  const one = async (id) => (await pool.query(`${SELECT} WHERE i.id = $1`, [id])).rows[0];

  // Who did what, never the note itself.
  const log = (req, action, followup) =>
    audit.record({
      userId: req.user.id,
      action,
      entity: 'intervention',
      entityId: followup.id,
      details: { status: followup.status, type: followup.type },
      ip: req.ip,
    });

  // A note belongs to the adviser who wrote it. A student can move to another adviser
  // (removed by one import, imported by another), and the new adviser must not read
  // or change the first adviser's notes.
  router.get(path, async (req, res) => {
    const student = await findOwnStudent(pool, req.params.id, req.user.id);
    const { rows } = await pool.query(
      `${SELECT} WHERE i.student_id = $1 AND i.adviser_id = $2
       ORDER BY i.created_at DESC, i.id DESC`,
      [student.id, req.user.id],
    );
    res.json({ followups: rows });
  });

  router.post(path, async (req, res) => {
    const student = await findOwnStudent(pool, req.params.id, req.user.id);
    const body = parseBody(newSchema, req.body);
    const { rows } = await pool.query(
      `INSERT INTO interventions (student_id, prediction_id, adviser_id, type, notes, status, follow_up_date)
       VALUES ($1, (SELECT id FROM predictions WHERE student_id = $1
                    ORDER BY created_at DESC, id DESC LIMIT 1), $2, $3, $4, $5, $6)
       RETURNING id`,
      [student.id, req.user.id, body.type, body.notes, body.status, body.followUpDate],
    );
    const followup = await one(rows[0].id);
    await log(req, 'followup_add', followup);
    res.status(201).json({ followup });
  });

  router.patch(`${path}/:followupId`, async (req, res) => {
    const student = await findOwnStudent(pool, req.params.id, req.user.id);
    const followupId = parseId(req.params.followupId);
    const body = parseBody(statusSchema, req.body);
    const { rowCount } = await pool.query(
      `UPDATE interventions SET status = $1, updated_at = now()
       WHERE id = $2 AND student_id = $3 AND adviser_id = $4`,
      [body.status, followupId, student.id, req.user.id],
    );
    if (rowCount === 0) throw notFound();
    const followup = await one(followupId);
    await log(req, 'followup_status', followup);
    res.json({ followup });
  });

  return router;
}
