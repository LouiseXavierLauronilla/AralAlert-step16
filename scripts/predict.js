// Try the AI from the command line: give it one student's numbers, get the
// predicted risk level and a probability for each level. Uses the same
// predictor the website will call, loaded from the default model (see src/paths.js).
//
// Usage:
//   npm run predict -- --example weak
//   npm run predict -- --example strong --attendance_rate 70
//   npm run predict -- --example no-midterm
//   npm run predict -- --attendance_rate 85 --study_hours_week 8 --prelim_grade 2.5 \
//     --midterm_grade 2.75 --quiz_avg 78 --activity_avg 82 --prev_gwa 2.5 --participation 6
// Use --midterm_grade none for a student who has not had midterms yet.

import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { FEATURE_NAMES, RISK_LEVELS } from '../src/ml/config.js';
import { loadModelFromFile } from '../src/ml/predictor.js';
import { DEFAULT_MODEL_FILE } from '../src/paths.js';

export const EXAMPLES = {
  weak: {
    attendance_rate: 68,
    study_hours_week: 4,
    prelim_grade: 3.9,
    midterm_grade: 4.1,
    quiz_avg: 58,
    activity_avg: 63,
    prev_gwa: 3.2,
    participation: 4,
  },
  strong: {
    attendance_rate: 98,
    study_hours_week: 16,
    prelim_grade: 1.25,
    midterm_grade: 1.5,
    quiz_avg: 95,
    activity_avg: 97,
    prev_gwa: 1.4,
    participation: 9,
  },
  'no-midterm': {
    attendance_rate: 80,
    study_hours_week: 8,
    prelim_grade: 2.75,
    midterm_grade: null,
    quiz_avg: 74,
    activity_avg: 78,
    prev_gwa: 2.6,
    participation: 6,
  },
};

export function buildRecord(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      example: { type: 'string' },
      ...Object.fromEntries(FEATURE_NAMES.map((name) => [name, { type: 'string' }])),
    },
  });

  if (values.example !== undefined && !(values.example in EXAMPLES)) {
    throw new Error(
      `Unknown example "${values.example}". Use one of: ${Object.keys(EXAMPLES).join(', ')}.`,
    );
  }

  const record = { ...(EXAMPLES[values.example] ?? {}) };
  for (const name of FEATURE_NAMES) {
    if (values[name] === undefined) continue;
    if (values[name] === 'none') {
      record[name] = null;
      continue;
    }
    const number = Number(values[name]);
    if (values[name].trim() === '' || !Number.isFinite(number)) {
      throw new Error(`${name} must be a number.`);
    }
    record[name] = number;
  }
  return record;
}

export function formatPrediction(result) {
  const lines = [
    `Risk level: ${result.riskLevel} (model v${result.modelVersion})`,
    ...RISK_LEVELS.map(
      (level) =>
        `  ${level.padEnd(10)} ${String(Math.round(result.probabilities[level] * 100)).padStart(3)}%`,
    ),
  ];
  if (result.lowConfidence) {
    lines.push(
      `Lower confidence: ${result.imputedFields.join(', ')} was missing and was filled with the typical value.`,
    );
  }
  return lines.join('\n') + '\n';
}

async function main() {
  try {
    const record = buildRecord(process.argv.slice(2));
    const model = await loadModelFromFile(process.env.MODEL_PATH || DEFAULT_MODEL_FILE);
    console.log('Student record:');
    for (const name of FEATURE_NAMES)
      console.log(`  ${name.padEnd(17)} ${record[name] ?? '(missing)'}`);
    console.log(`\n${formatPrediction(model.predict(record))}`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
