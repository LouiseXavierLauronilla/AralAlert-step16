// Saves one class record and scores every student, in one transaction.
//
// A class record is this adviser's section + subject + current term. All or
// nothing: a file with any wrong row saves nothing, and every problem is
// reported by line and column. A good file creates the class if it is new,
// adds or updates the students and this term's record for each, and stores a
// new prediction per student, so earlier weeks stay on record.
//
// Uploading again is a sync: the newest file becomes the class list. Students
// missing from the file leave the class (their section is cleared) only after
// the adviser confirms. Their records, predictions, notes and login stay.

import { withTransaction } from '../db.js';
import { AppError } from '../middleware/errors.js';
import { parseClassCsv } from '../import/class-csv.js';
import { FEATURES, RISK_LEVELS } from '../ml/config.js';
import { SUBJECT } from '../ml/subject.js';
import { storePredictions } from './predictions.js';
import { scoreRecord } from './scoring.js';

// The database keeps these precisions; scoring uses the same rounded values.
const DECIMALS = { study_hours_week: 1, participation: 0 };
const roundForDatabase = (name, value) => {
  if (value === null) return null;
  const factor = 10 ** (DECIMALS[name] ?? 2);
  return Math.round(value * factor) / factor;
};

function invalidFile(parsed) {
  let message;
  if (parsed.fileError) message = parsed.fileError;
  else if (parsed.missingColumns.length > 0) {
    message = `The file is missing these columns: ${parsed.missingColumns.join(', ')}.`;
  } else {
    message = 'Some rows have problems. Nothing was saved. Fix the file and upload it again.';
  }
  return new AppError(
    400,
    'IMPORT_INVALID',
    message,
    {},
    {
      errors: parsed.errors,
      errorsTruncated: parsed.errorsTruncated,
      missingColumns: parsed.missingColumns,
      fileError: parsed.fileError,
    },
  );
}

function unknownSubject() {
  return new AppError(400, 'VALIDATION', 'Check the fields marked below.', {
    subjectCode: `This model is trained only for ${SUBJECT.code} ${SUBJECT.name}.`,
  });
}

function confirmRemovalsError(studentNos) {
  const n = studentNos.length;
  const who = n === 1 ? '1 student who is' : `${n} students who are`;
  return new AppError(
    409,
    'CONFIRM_REMOVALS',
    `This file is missing ${who} on your list now: ${studentNos.join(', ')}. They will be removed from this class. Continue?`,
    {},
    { studentNos },
  );
}

export function createClassImportService({ pool, models, audit }) {
  async function importClass({ adviserId, section, csv, confirmRemovals = false, ip = null }) {
    if (section.subjectCode !== SUBJECT.code) throw unknownSubject();

    const parsed = parseClassCsv(csv);
    if (parsed.fileError || parsed.missingColumns.length > 0 || parsed.errors.length > 0) {
      throw invalidFile(parsed);
    }

    const active = await models.getActive();
    if (!active) {
      throw new AppError(
        503,
        'NO_ACTIVE_MODEL',
        'No AI model is active. Ask the admin to set one up.',
      );
    }

    const rows = parsed.rows.map((row) => ({
      ...row,
      record: Object.fromEntries(
        FEATURES.map((f) => [f.name, roundForDatabase(f.name, row.record[f.name])]),
      ),
    }));
    const incomingNos = rows.map((r) => r.studentNo);

    const summary = await withTransaction(pool, async (db) => {
      const term = (await db.query('SELECT id FROM terms WHERE is_current')).rows[0];
      if (!term) {
        throw new AppError(
          409,
          'NO_CURRENT_TERM',
          'There is no current term. Ask the admin to set one up.',
        );
      }

      // ---- the class record: reuse this adviser's own, or create a new one
      const selectSection = () =>
        db.query(
          `SELECT id, adviser_id FROM sections
           WHERE code = $1 AND subject_code = $2 AND term_id = $3 FOR UPDATE`,
          [section.code, SUBJECT.code, term.id],
        );
      let found = (await selectSection()).rows[0];
      let created = false;
      if (!found) {
        const fields = {};
        if (!section.program) fields.program = 'Enter the program for a new section.';
        if (!section.yearLevel) fields.yearLevel = 'Choose the year level for a new section.';
        if (Object.keys(fields).length > 0) {
          throw new AppError(400, 'VALIDATION', 'Check the fields marked below.', fields);
        }
        const inserted = await db.query(
          `INSERT INTO sections (code, program, year_level, term_id, adviser_id, subject_code, subject_name)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (code, subject_code, term_id) DO NOTHING RETURNING id, adviser_id`,
          [
            section.code,
            section.program,
            section.yearLevel,
            term.id,
            adviserId,
            SUBJECT.code,
            SUBJECT.name,
          ],
        );
        created = inserted.rowCount > 0;
        found = created ? inserted.rows[0] : (await selectSection()).rows[0];
      }
      if (found.adviser_id !== adviserId) {
        throw new AppError(409, 'SECTION_NOT_YOURS', 'That section belongs to another adviser.', {
          sectionCode: 'That section belongs to another adviser.',
        });
      }

      // ---- students who already belong to someone else's class stop the import
      const existing = await db.query(
        `SELECT s.student_no, sec.adviser_id
         FROM students s LEFT JOIN sections sec ON sec.id = s.section_id
         WHERE s.student_no = ANY($1::text[])`,
        [incomingNos],
      );
      const owner = new Map(existing.rows.map((r) => [r.student_no, r.adviser_id]));
      const clashes = rows
        .filter((r) => {
          const ownerId = owner.get(r.studentNo) ?? null;
          return ownerId !== null && ownerId !== adviserId;
        })
        .map((r) => ({
          line: r.line,
          column: 'student_no',
          message: "belongs to another adviser's class",
        }));
      if (clashes.length > 0) {
        throw invalidFile({
          errors: clashes,
          errorsTruncated: false,
          missingColumns: [],
          fileError: null,
        });
      }

      const current = await db.query(
        'SELECT student_no FROM students WHERE section_id = $1 FOR UPDATE',
        [found.id],
      );
      const inClass = new Set(current.rows.map((r) => r.student_no));
      const incomingSet = new Set(incomingNos);
      const missing = current.rows.map((r) => r.student_no).filter((no) => !incomingSet.has(no));
      missing.sort();
      if (missing.length > 0 && !confirmRemovals) throw confirmRemovalsError(missing);

      const createdCount = incomingNos.filter((no) => !inClass.has(no)).length;
      const updatedCount = incomingNos.length - createdCount;

      // ---- students, this term's records, and one new prediction each
      const students = await db.query(
        `INSERT INTO students (student_no, first_name, last_name, section_id)
         SELECT t.student_no, t.first_name, t.last_name, $2::int
         FROM jsonb_to_recordset($1::jsonb) AS t(student_no text, first_name text, last_name text)
         ON CONFLICT (student_no) DO UPDATE
           SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name,
               section_id = EXCLUDED.section_id
         RETURNING id, student_no`,
        [
          JSON.stringify(
            rows.map((r) => ({
              student_no: r.studentNo,
              first_name: r.firstName,
              last_name: r.lastName,
            })),
          ),
          found.id,
        ],
      );
      const studentId = new Map(students.rows.map((r) => [r.student_no, r.id]));

      const records = await db.query(
        `INSERT INTO student_records (student_id, term_id, attendance_rate, study_hours_week, prelim_grade,
           midterm_grade, quiz_avg, activity_avg, prev_gwa, participation, updated_by, updated_at)
         SELECT t.student_id, $2::int, t.attendance_rate, t.study_hours_week, t.prelim_grade, t.midterm_grade,
                t.quiz_avg, t.activity_avg, t.prev_gwa, t.participation, $3::int, now()
         FROM jsonb_to_recordset($1::jsonb)
           AS t(student_id int, attendance_rate numeric, study_hours_week numeric, prelim_grade numeric,
                midterm_grade numeric, quiz_avg numeric, activity_avg numeric, prev_gwa numeric,
                participation smallint)
         ON CONFLICT (student_id, term_id) DO UPDATE
           SET attendance_rate = EXCLUDED.attendance_rate, study_hours_week = EXCLUDED.study_hours_week,
               prelim_grade = EXCLUDED.prelim_grade, midterm_grade = EXCLUDED.midterm_grade,
               quiz_avg = EXCLUDED.quiz_avg, activity_avg = EXCLUDED.activity_avg,
               prev_gwa = EXCLUDED.prev_gwa, participation = EXCLUDED.participation,
               updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING id, student_id`,
        [
          JSON.stringify(
            rows.map((r) => ({ student_id: studentId.get(r.studentNo), ...r.record })),
          ),
          term.id,
          adviserId,
        ],
      );
      const recordId = new Map(records.rows.map((r) => [r.student_id, r.id]));

      const byRisk = Object.fromEntries(RISK_LEVELS.map((level) => [level, 0]));
      let lowConfidence = 0;
      const items = rows.map((r) => {
        const scored = scoreRecord(active.model, r.record);
        byRisk[scored.riskLevel]++;
        if (scored.lowConfidence) lowConfidence++;
        const id = studentId.get(r.studentNo);
        return { studentId: id, recordId: recordId.get(id), scored };
      });
      await storePredictions(db, items, { modelVersionId: active.id, createdBy: adviserId });

      const unlinked = await db.query(
        `UPDATE students SET section_id = NULL
         WHERE section_id = $1 AND NOT (student_no = ANY($2::text[]))
         RETURNING student_no`,
        [found.id, incomingNos],
      );

      return {
        section: { id: found.id, code: section.code, created },
        subject: { code: SUBJECT.code, name: SUBJECT.name },
        students: {
          total: rows.length,
          created: createdCount,
          updated: updatedCount,
          removed: unlinked.rowCount,
        },
        byRisk,
        lowConfidence,
        modelVersion: active.version,
      };
    });

    // Counts only: no names or numbers of students go into the log.
    await audit.record({
      userId: adviserId,
      action: 'class_import',
      entity: 'section',
      entityId: summary.section.id,
      details: {
        code: summary.section.code,
        subjectCode: SUBJECT.code,
        rows: summary.students.total,
        created: summary.students.created,
        updated: summary.students.updated,
        removed: summary.students.removed,
      },
      ip,
    });
    return summary;
  }

  return { importClass };
}
