// Reads an adviser's class-record CSV and checks every value before anything is
// saved. It is all or nothing: if any row is wrong, no rows are returned and
// every problem is listed with its line and column, so the adviser can fix the
// file once and upload it again.

import { parse } from 'csv-parse/sync';
import { FEATURES } from '../ml/config.js';

export const MAX_ROWS = 500;
export const MAX_ERRORS = 100;
export const ID_COLUMNS = ['student_no', 'first_name', 'last_name'];

const MAX_STUDENT_NO = 40;
const MAX_NAME = 80;

const REQUIRED_COLUMNS = [...ID_COLUMNS, ...FEATURES.filter((f) => !f.optional).map((f) => f.name)];

// "Student No", "student-no" and " STUDENT_NO " all mean student_no.
export const normalizeHeader = (name) =>
  String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

// (U+FEFF is the invisible mark some programs put at the start of a CSV file.)
export const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

const hasControlCharacter = (text) => [...text].some((ch) => ch < ' ' || ch === '\u007f');

function checkText(raw, max) {
  const text = String(raw ?? '').trim();
  if (text === '') return { error: 'is required' };
  if (text.length > max) return { error: `must be ${max} characters or fewer` };
  if (hasControlCharacter(text)) return { error: 'has characters that are not allowed' };
  return { value: text };
}

export function checkNumber(raw, feature) {
  let text = String(raw ?? '').trim();
  if (feature.unit === '%' && text.endsWith('%')) text = text.slice(0, -1).trim();
  if (text === '') return feature.optional ? { value: null } : { error: 'is required' };
  const value = Number(text);
  if (!Number.isFinite(value)) return { error: 'must be a number' };
  if (value < feature.min || value > feature.max) {
    return { error: `must be from ${feature.min} to ${feature.max}` };
  }
  if (feature.integer && !Number.isInteger(value)) return { error: 'must be a whole number' };
  return { value };
}

export function readableReason(err) {
  if (err.code === 'CSV_QUOTE_NOT_CLOSED') return 'a quote is opened but never closed';
  if (String(err.code).includes('QUOTE')) return 'a quote is in the wrong place';
  return 'the text is not valid CSV';
}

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

export function parseClassCsv(text) {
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
  const firstLineOf = new Map();
  const problem = (line, column, message) => errors.push({ line, column, message });

  for (const { record, info } of records) {
    const line = info.lines;

    if (info.error?.code === 'CSV_RECORD_INCONSISTENT_COLUMNS') {
      problem(
        line,
        null,
        `has ${info.error.record.length} values but the header has ${info.columns.length}`,
      );
      continue;
    }

    const before = errors.length;
    const row = { line, record: {} };

    const studentNo = checkText(record.student_no, MAX_STUDENT_NO);
    if (studentNo.error) problem(line, 'student_no', studentNo.error);
    else if (firstLineOf.has(studentNo.value)) {
      problem(
        line,
        'student_no',
        `appears again (first on line ${firstLineOf.get(studentNo.value)})`,
      );
    } else {
      firstLineOf.set(studentNo.value, line);
      row.studentNo = studentNo.value;
    }

    for (const [column, key] of [
      ['first_name', 'firstName'],
      ['last_name', 'lastName'],
    ]) {
      const name = checkText(record[column], MAX_NAME);
      if (name.error) problem(line, column, name.error);
      else row[key] = name.value;
    }

    for (const feature of FEATURES) {
      const checked = checkNumber(record[feature.name], feature);
      if (checked.error) problem(line, feature.name, checked.error);
      else row.record[feature.name] = checked.value;
    }

    if (errors.length === before) {
      rows.push({
        line,
        studentNo: row.studentNo,
        firstName: row.firstName,
        lastName: row.lastName,
        record: row.record,
      });
    }
  }

  if (errors.length > 0) {
    return result({
      errors: errors.slice(0, MAX_ERRORS),
      errorsTruncated: errors.length > MAX_ERRORS,
    });
  }
  return result({ rows });
}
