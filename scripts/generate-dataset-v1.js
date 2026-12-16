// LEGACY generator: makes the first synthetic dataset (data/synthetic-v1.csv).
//
// The revision builds the system for one subject, and its generator is
// scripts/generate-dataset.js. This older general-class generator stays for now
// because the seeded demo data (src/seed.js), the demo CSV files (demo/) and model
// v1 are still built from it. It goes away when the app switches to model v2.
//
// Real student grades are personal data under RA 10173, so we train on made-up
// students. Each student gets a hidden "ability" on the 1.00-5.00 scale, drawn
// so the four risk levels come out about equal. Every feature is that ability
// plus random noise, so the features predict the risk level, but not perfectly.
// The final grade adds its own noise (a final exam can go either way), and the
// label is that final grade's risk level.
//
// Usage: node scripts/generate-dataset-v1.js [--rows 2000] [--seed 2026] [--out data/synthetic-v1.csv]

import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { FEATURE_NAMES, LABEL_COLUMN, RISK_LEVELS, gradeToRisk } from '../src/ml/config.js';
import { createRng, shuffle } from '../src/ml/random.js';

// Hidden ability ranges, one per risk level, on the grade scale.
const ABILITY_RANGES = {
  Excellent: [1.0, 1.62],
  Good: [1.63, 2.37],
  Average: [2.38, 3.0],
  'At-Risk': [3.01, 4.6],
};

const MIDTERM_MISSING_RATE = 0.12;
const DUPLICATE_RATE = 0.01;

const clip = (x, min, max) => Math.min(max, Math.max(min, x));
const round = (x, digits) => Number(x.toFixed(digits));

// Turns a grade into the matching percentage: 1.00 -> 100, 3.00 -> 75, 5.00 -> 50.
const gradeToPercent = (grade) => 100 - (grade - 1) * 12.5;

function makeStudent(level, rng) {
  const [lo, hi] = ABILITY_RANGES[level];
  const a = rng.uniform(lo, hi);
  const percent = gradeToPercent(a);
  const finalGrade = clip(a + rng.normal(0, 0.12), 1, 5);

  return {
    attendance_rate: round(clip(98 - (a - 1) * 7 + rng.normal(0, 5), 40, 100), 1),
    study_hours_week: round(clip(16 - (a - 1) * 3 + rng.normal(0, 3.5), 0, 40), 1),
    prelim_grade: round(clip(a + rng.normal(0, 0.32), 1, 5), 2),
    midterm_grade:
      rng.next() < MIDTERM_MISSING_RATE ? null : round(clip(a + rng.normal(0, 0.25), 1, 5), 2),
    quiz_avg: round(clip(percent + rng.normal(0, 7), 0, 100), 1),
    activity_avg: round(clip(percent + 4 + rng.normal(0, 8), 0, 100), 1),
    prev_gwa: round(clip(0.7 * a + 0.6 + rng.normal(0, 0.35), 1, 5), 2),
    participation: clip(Math.round(9.5 - (a - 1) * 1.6 + rng.normal(0, 1.3)), 1, 10),
    [LABEL_COLUMN]: gradeToRisk(finalGrade),
  };
}

export function generateDataset({ rows = 2000, seed = 2026 } = {}) {
  const rng = createRng(seed);
  const students = Array.from({ length: rows }, (_, i) =>
    makeStudent(RISK_LEVELS[i % RISK_LEVELS.length], rng),
  );

  // A few exact duplicates, like a record entered twice, for the cleaning step to remove.
  const duplicates = Array.from({ length: Math.round(rows * DUPLICATE_RATE) }, () => ({
    ...students[rng.int(students.length)],
  }));

  return shuffle([...students, ...duplicates], rng);
}

export function toCsv(rows) {
  const columns = [...FEATURE_NAMES, LABEL_COLUMN];
  const lines = rows.map((row) => columns.map((c) => row[c] ?? '').join(','));
  return [columns.join(','), ...lines].join('\n') + '\n';
}

function main() {
  const { values } = parseArgs({
    options: {
      rows: { type: 'string', default: '2000' },
      seed: { type: 'string', default: '2026' },
      out: { type: 'string', default: 'data/synthetic-v1.csv' },
    },
  });
  const rows = generateDataset({ rows: Number(values.rows), seed: Number(values.seed) });
  writeFileSync(values.out, toCsv(rows));

  const counts = Object.fromEntries(
    RISK_LEVELS.map((level) => [level, rows.filter((r) => r[LABEL_COLUMN] === level).length]),
  );
  console.log(`Wrote ${rows.length} rows to ${values.out}`, counts);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
