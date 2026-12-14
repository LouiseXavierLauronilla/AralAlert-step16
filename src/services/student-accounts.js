// Which class record a Student account belongs to. A record is found only by its
// exact student number: there is no search or list, so student names can't be browsed.

import { AppError } from '../middleware/errors.js';

const refuse = (status, code, message) =>
  new AppError(status, code, message, { studentNo: message });

const NOT_FOUND = 'No student has that number. Ask the adviser to import the class list first.';
// A pasted line with a separator we do not read (" - ", "/", just a space) ends up as one long
// "number" with a space in it. The import does allow spaces in a number, but they are rare, so
// when nothing matches and the text has a space, the likelier mistake is the pasted line.
const TYPE_JUST_THE_NUMBER = 'No student has that number. Type just the number, like 2024-0001.';

// Accepts the number alone, or the whole worklist line "2024-0001 · BSIT-3A".
export function readStudentNo(text) {
  const [studentNo, sectionCode] = text.split('·').map((part) => part.trim());
  return { studentNo, sectionCode: sectionCode || null };
}

// Returns { id, studentNo, fullName, sectionCode } or throws the reason it cannot be
// linked. userId is the account being edited: its own record is never refused.
// With lock (inside a transaction), a second admin waits until the first is done.
export async function findLinkableStudent(db, text, { userId = null, lock = false } = {}) {
  const { studentNo, sectionCode } = readStudentNo(text);
  // Locked in its own query, so the details below are read after any wait.
  if (lock) await db.query('SELECT id FROM students WHERE student_no = $1 FOR UPDATE', [studentNo]);

  const { rows } = await db.query(
    `SELECT s.id, s.first_name, s.last_name, s.user_id, sec.code, t.is_current,
            u.email, u.is_active
     FROM students s
     LEFT JOIN sections sec ON sec.id = s.section_id
     LEFT JOIN terms t ON t.id = sec.term_id
     LEFT JOIN users u ON u.id = s.user_id
     WHERE s.student_no = $1`,
    [studentNo],
  );
  const row = rows[0];
  if (!row) {
    throw refuse(404, 'STUDENT_NOT_FOUND', /\s/.test(studentNo) ? TYPE_JUST_THE_NUMBER : NOT_FOUND);
  }
  const found = {
    id: row.id,
    studentNo,
    fullName: `${row.first_name} ${row.last_name}`,
    sectionCode: row.code,
  };
  if (userId !== null && row.user_id === userId) return found;

  if (!row.is_current) {
    throw refuse(
      409,
      'STUDENT_NOT_ENROLLED',
      'This student is not enrolled in a section this term.',
    );
  }
  if (sectionCode && sectionCode.toLowerCase() !== row.code.toLowerCase()) {
    throw refuse(409, 'SECTION_MISMATCH', `${studentNo} is in ${row.code}, not ${sectionCode}.`);
  }
  if (row.user_id !== null) {
    const advice = row.is_active ? 'Use Reset password on that account.' : 'Reactivate it instead.';
    throw refuse(
      409,
      'STUDENT_HAS_ACCOUNT',
      `This student already has an account (${row.email}). ${advice}`,
    );
  }
  return found;
}

// The student record an account is linked to now, or null.
export async function linkedRecord(db, userId) {
  const { rows } = await db.query('SELECT id, student_no FROM students WHERE user_id = $1', [
    userId,
  ]);
  return rows[0] ? { id: rows[0].id, studentNo: rows[0].student_no } : null;
}

export async function unlinkStudent(db, userId) {
  await db.query('UPDATE students SET user_id = NULL WHERE user_id = $1', [userId]);
}

// Call after findLinkableStudent with lock, in the same transaction.
export async function linkStudent(db, studentId, userId) {
  await db.query('UPDATE students SET user_id = $2 WHERE id = $1', [studentId, userId]);
}

// Map of user id to { studentNo, sectionCode }, for the admin's user list.
export async function linkedStudentsFor(db, userIds) {
  const { rows } = await db.query(
    `SELECT s.user_id, s.student_no, sec.code
     FROM students s
     LEFT JOIN sections sec ON sec.id = s.section_id
     WHERE s.user_id = ANY($1::int[])`,
    [userIds],
  );
  return new Map(rows.map((r) => [r.user_id, { studentNo: r.student_no, sectionCode: r.code }]));
}
