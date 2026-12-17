// Makes a made-up PAST class for the back-test page: the eight inputs plus the
// final grade each student ended with (demo/past-class-backtest.csv).
//
// It uses the same made-up student maker as the training data, but a different
// seed, so the model has never seen these students. That is what a real past
// class would be: new students the model was not trained on. The grades are
// invented, so the back-test of this file shows the page works, not how well the
// model does on real students.
//
// Usage: node scripts/generate-past-class.js [--rows 120] [--seed 7117] [--out demo/past-class-backtest.csv]

import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { FEATURE_NAMES, RISK_LEVELS } from '../src/ml/config.js';
import { createRng, shuffle } from '../src/ml/random.js';
import { FINAL_GRADE_COLUMN } from '../src/import/backtest-csv.js';
import { levelCounts, makeStudent } from './generate-dataset.js';

export function generatePastClass({ rows = 120, seed = 7117 } = {}) {
  const rng = createRng(seed);
  const levels = shuffle(
    levelCounts(rows).flatMap((count, i) => Array(count).fill(RISK_LEVELS[i])),
    rng,
  );
  return levels.map((level) => {
    const { row, finalGrade } = makeStudent(level, rng);
    return { ...row, [FINAL_GRADE_COLUMN]: finalGrade };
  });
}

export function toPastClassCsv(students) {
  const columns = [...FEATURE_NAMES, FINAL_GRADE_COLUMN];
  const lines = students.map((s) => columns.map((c) => s[c] ?? '').join(','));
  return `${[columns.join(','), ...lines].join('\n')}\n`;
}

function main() {
  const { values } = parseArgs({
    options: {
      rows: { type: 'string', default: '120' },
      seed: { type: 'string', default: '7117' },
      out: { type: 'string', default: 'demo/past-class-backtest.csv' },
    },
  });
  const students = generatePastClass({ rows: Number(values.rows), seed: Number(values.seed) });
  writeFileSync(values.out, toPastClassCsv(students));
  console.log(`Wrote ${students.length} made-up past-class students to ${values.out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
