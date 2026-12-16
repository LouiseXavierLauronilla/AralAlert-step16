// What deleting an account would take with it, and the delete itself.
// Class data is not removed by the database when an adviser is deleted (their
// sections would only lose the adviser id), so this file deletes those rows
// only after the second confirmation.

import { AppError } from '../middleware/errors.js';
import { withTransaction } from '../db.js';

const IMPACT_SQL = `
  SELECT u.id, u.role, u.is_active,
         (SELECT count(*)::int FROM sections WHERE adviser_id = u.id) AS class_records,
         (SELECT count(*)::int
            FROM students s
            JOIN sections sec ON sec.id = s.section_id
           WHERE sec.adviser_id = u.id) AS students
  FROM users u
  WHERE u.id = $1`;

function deleteImpact(row) {
  return {
    role: row.role,
    classRecords: row.class_records,
    students: row.students,
  };
}

export async function getDeleteCheck(db, id) {
  const { rows } = await db.query(IMPACT_SQL, [id]);
  return rows[0] ? deleteImpact(rows[0]) : null;
}

function lastAdminError() {
  return new AppError(409, 'LAST_ADMIN', 'You cannot delete the last active administrator.');
}

function confirmClassRecordsError(impact) {
  const records =
    impact.classRecords === 1 ? '1 class record' : `${impact.classRecords} class records`;
  const students = impact.students === 1 ? '1 student' : `${impact.students} students`;
  return new AppError(
    409,
    'CONFIRM_CLASS_RECORDS',
    `This will also delete ${records} and ${students}, with all their scores and follow-up notes. This cannot be undone.`,
    {},
    { classRecords: impact.classRecords, students: impact.students },
  );
}

export async function deleteUser(pool, { actorId, id, confirmClassRecords = false }) {
  return withTransaction(pool, async (db) => {
    const { rows } = await db.query(`${IMPACT_SQL} FOR UPDATE OF u`, [id]);
    const row = rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'User not found.');

    const impact = deleteImpact(row);
    if (row.role === 'admin' && row.is_active) {
      const { rows: admins } = await db.query(
        `SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND is_active`,
      );
      if (admins[0].n <= 1) throw lastAdminError();
    }
    if (id === actorId) {
      throw new AppError(409, 'SELF_LOCKOUT', 'You cannot delete your own account.');
    }

    if (impact.classRecords > 0 && !confirmClassRecords) {
      throw confirmClassRecordsError(impact);
    }

    if (impact.classRecords > 0) {
      await db.query(
        `DELETE FROM students WHERE section_id IN (SELECT id FROM sections WHERE adviser_id = $1)`,
        [id],
      );
      await db.query('DELETE FROM sections WHERE adviser_id = $1', [id]);
    }

    await db.query(`DELETE FROM session WHERE sess->>'userId' = $1::text`, [id]);
    await db.query('DELETE FROM users WHERE id = $1', [id]);
    return impact;
  });
}
