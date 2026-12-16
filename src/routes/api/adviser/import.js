// Adviser: upload a section's class records (CSV text), and the small helpers
// the import page needs.

import { Router } from 'express';
import { z } from 'zod';
import { classCsvTemplate } from '../../../import/template.js';
import { parseBody } from '../../../middleware/validate.js';
import { SUBJECT } from '../../../ml/subject.js';

const importSchema = z.object({
  sectionCode: z
    .string({ error: 'Enter the section code.' })
    .trim()
    .min(1, 'Enter the section code.')
    .max(20, 'Use 20 characters or fewer.')
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/,
      'Use letters, numbers, spaces, dashes, dots or underscores.',
    )
    .transform((code) => code.toUpperCase()),
  subjectCode: z.string({ error: 'Choose the subject.' }).trim().min(1, 'Choose the subject.'),
  program: z
    .string()
    .trim()
    .max(20, 'Use 20 characters or fewer.')
    .optional()
    .transform((value) => value || undefined),
  yearLevel: z
    .number({ error: 'Choose the year level.' })
    .int('Choose the year level.')
    .min(1, 'Choose the year level.')
    .max(6, 'Choose the year level.')
    .optional(),
  csv: z
    .string({ error: 'Choose a CSV file.' })
    .min(1, 'Choose a CSV file.')
    .max(1_000_000, 'The file is too large. The limit is 1 MB.'),
  confirmRemovals: z.boolean().optional().default(false),
});

export function createImportRouter({ pool, classImport }) {
  const router = Router();

  router.get('/sections', async (req, res) => {
    const { rows } = await pool.query(
      `SELECT s.id, s.code, s.program, s.year_level AS "yearLevel",
              s.subject_code AS "subjectCode", s.subject_name AS "subjectName",
              count(st.id) AS "studentCount"
       FROM sections s
       JOIN terms t ON t.id = s.term_id AND t.is_current
       LEFT JOIN students st ON st.section_id = s.id
       WHERE s.adviser_id = $1
       GROUP BY s.id
       ORDER BY s.code`,
      [req.user.id],
    );
    res.json({
      subject: { code: SUBJECT.code, name: SUBJECT.name },
      sections: rows,
    });
  });

  router.get('/import-template.csv', (req, res) => {
    res
      .type('text/csv')
      .set('Content-Disposition', 'attachment; filename="class-records-template.csv"')
      .send(classCsvTemplate());
  });

  router.post('/import', async (req, res) => {
    const body = parseBody(importSchema, req.body);
    const summary = await classImport.importClass({
      adviserId: req.user.id,
      section: {
        code: body.sectionCode,
        subjectCode: body.subjectCode,
        program: body.program,
        yearLevel: body.yearLevel,
      },
      csv: body.csv,
      confirmRemovals: body.confirmRemovals,
      ip: req.ip,
    });
    res.json(summary);
  });

  return router;
}
