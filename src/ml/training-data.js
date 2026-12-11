// Checks a training CSV (already parsed into objects of strings) before any
// training starts: every column is there, every value is a number in its range,
// and every label is one of the four risk levels.

import { FEATURES, LABEL_COLUMN, RISK_LEVELS } from './config.js';

const REQUIRED_COLUMNS = [...FEATURES.map((f) => f.name), LABEL_COLUMN];

function checkValue(raw, feature) {
  const text = raw === undefined || raw === null ? '' : String(raw).trim();
  if (text === '') {
    return feature.optional ? { value: null } : { error: 'is required' };
  }
  const value = Number(text);
  if (!Number.isFinite(value)) return { error: 'must be a number' };
  if (value < feature.min || value > feature.max) {
    return { error: `must be from ${feature.min} to ${feature.max}` };
  }
  if (feature.integer && !Number.isInteger(value)) return { error: 'must be a whole number' };
  return { value };
}

export function validateTrainingRecords(records) {
  const columns = new Set(records.flatMap((r) => Object.keys(r)));
  const missingColumns = REQUIRED_COLUMNS.filter((c) => !columns.has(c));
  if (missingColumns.length > 0) return { rows: [], errors: [], missingColumns };

  const rows = [];
  const errors = [];
  records.forEach((record, index) => {
    const line = index + 2; // line 1 is the header
    const row = {};
    const rowErrors = [];

    for (const feature of FEATURES) {
      const { value, error } = checkValue(record[feature.name], feature);
      if (error) rowErrors.push({ line, column: feature.name, message: error });
      else row[feature.name] = value;
    }

    const label = String(record[LABEL_COLUMN] ?? '').trim();
    if (RISK_LEVELS.includes(label)) row[LABEL_COLUMN] = label;
    else {
      rowErrors.push({
        line,
        column: LABEL_COLUMN,
        message: `must be one of ${RISK_LEVELS.join(', ')}`,
      });
    }

    if (rowErrors.length > 0) errors.push(...rowErrors);
    else rows.push(row);
  });

  return { rows, errors, missingColumns };
}
