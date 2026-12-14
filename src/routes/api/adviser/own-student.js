// The one check behind every "open this student" route: the student must be in
// one of the signed-in adviser's sections this term. Another adviser's student
// answers exactly like one that does not exist.

import { AppError } from '../../../middleware/errors.js';

const MAX_ID = 2147483647; // the largest value an integer column holds

export const notFound = () =>
  new AppError(404, 'NOT_FOUND', 'This student is not in your sections.');

// An id from the address bar, or a 404 for anything that cannot be one.
export function parseId(param) {
  const id = /^\d+$/.test(param) ? Number(param) : 0;
  if (id < 1 || id > MAX_ID) throw notFound();
  return id;
}

export async function findOwnStudent(pool, param, adviserId) {
  const { rows } = await pool.query(
    `SELECT s.id, s.student_no AS "studentNo", s.first_name AS "firstName",
            s.last_name AS "lastName", sec.code AS "sectionCode", sec.term_id AS "termId"
     FROM students s
     JOIN sections sec ON sec.id = s.section_id
     JOIN terms t ON t.id = sec.term_id AND t.is_current
     WHERE s.id = $1 AND sec.adviser_id = $2`,
    [parseId(param), adviserId],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}
