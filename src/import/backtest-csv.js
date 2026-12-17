// Reads a past class's CSV for the back-test: the eight inputs the model uses and
// the final grade the student really got. Nothing that names a student is needed,
// so student numbers and names are not read even if the file has those columns.
// All or nothing, like the class import: any wrong row means no rows are returned
// and every problem is listed with its line and column.

import { parse } from 'csv-parse/sync';
import { FEATURES } from '../ml/config.js';
import {
  checkNumber,
  MAX_ERRORS,
  MAX_ROWS,
  normalizeHeader,
  readableReason,
  stripBom,
} from './class-csv.js';

export const FINAL_GRADE_COLUMN = 'final_grade';
const FINAL_GRADE = { min: 1, max: 5 };

const REQUIRED_COLUMNS = [
  ...FEATURES.filter((f) => !f.optional).map((f) => f.name),
  FINAL_GRADE_COLUMN,
];

function result(overrides = {}) {
  return {
    rows: [],
    errors: [],
    errorsTruncated: false,
    missingColumns: [],
    fileError: null,
    ...overrides,
  };
}

export function parseBacktestCsv(text) {
  if (typeof text !== 'string' || stripBom(text).trim() === '') {
    return result({ fileError: 'The file is empty.' });
  }

  let header = [];
  let records;
  try {
    records = parse(text, {
      bom: true,
      columns: (names) => {
        header = names.map(normalizeHeader);
        return header;
      },
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
      info: true,
    });
  } catch (err) {
    const where = err.lines ? ` (line ${err.lines})` : '';
    return result({
      fileError: `The file could not be read as CSV${where}: ${readableReason(err)}.`,
    });
  }

  const repeated = header.find((name, i) => name !== '' && header.indexOf(name) !== i);
  if (repeated) {
    return result({ fileError: `The column ${repeated} appears more than once in the header.` });
  }

  const missingColumns = REQUIRED_COLUMNS.filter((name) => !header.includes(name));
  if (missingColumns.length > 0) return result({ missingColumns });

  if (records.length === 0) {
    return result({ fileError: 'The file has a header but no student rows.' });
  }
  if (records.length > MAX_ROWS) {
    return result({
      fileError: `The file has more than ${MAX_ROWS} student rows. Split it by section.`,
    });
  }

  const rows = [];
  const errors = [];

  for (const { record, info } of records) {
    const line = info.lines;

    if (info.error?.code === 'CSV_RECORD_INCONSISTENT_COLUMNS') {
      errors.push({
        line,
        column: null,
        message: `has ${info.error.record.length} values but the header has ${info.columns.length}`,
      });
      continue;
    }

    const before = errors.length;
    const values = {};
    for (const feature of FEATURES) {
      const checked = checkNumber(record[feature.name], feature);
      if (checked.error) errors.push({ line, column: feature.name, message: checked.error });
      else values[feature.name] = checked.value;
    }
    const grade = checkNumber(record[FINAL_GRADE_COLUMN], { ...FINAL_GRADE, unit: '' });
    if (grade.error) errors.push({ line, column: FINAL_GRADE_COLUMN, message: grade.error });

    if (errors.length === before) rows.push({ line, record: values, finalGrade: grade.value });
  }

  if (errors.length > 0) {
    return result({
      errors: errors.slice(0, MAX_ERRORS),
      errorsTruncated: errors.length > MAX_ERRORS,
    });
  }
  return result({ rows });
}
