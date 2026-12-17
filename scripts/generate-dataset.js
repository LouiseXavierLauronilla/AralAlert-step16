// Makes the synthetic training dataset (data/synthetic-cc316-v2.csv).
//
// Real student grades are personal data under RA 10173, so we train on made-up
// students. The made-up class follows the grading system of ONE subject (see
// src/ml/subject.js), the way a real class record does:
//
//  1. Each student gets a hidden overall level, a percentage drawn so the final
//     grades come out in the mix the subject file assumes.
//  2. From it we make the student's score in each grading part (quizzes, oral
//     recitation, projects, term examination) for the first half of the term and
//     the second half, with random noise and a shift in the second half, because
//     students speed up or slow down.
//  3. The final percentage is the weighted total of the parts, the final grade
//     is that percentage on the CTU table, and the label is the risk level of
//     that grade.
//  4. The eight inputs are what an adviser would have BEFORE the final exam:
//     first-half scores, the midterm grade (blank for some students, as when the
//     midterm is not in yet), an early-term grade, attendance, study hours and
//     the previous GWA. The second half, and so the final exam, stays unknown,
//     which is the whole early-warning idea.
//
// Usage: node scripts/generate-dataset.js [--rows 2000] [--seed 2026] [--out data/synthetic-cc316-v2.csv]

import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { FEATURE_NAMES, LABEL_COLUMN, RISK_LEVELS } from '../src/ml/config.js';
import { createRng, shuffle } from '../src/ml/random.js';
import { GRADE_MIX, GRADING_PARTS, percentToGrade, percentToRisk } from '../src/ml/subject.js';

// Where each level's students are drawn, as an overall percentage. They line up
// with the transmutation table: 93 and above is Excellent, 49 and below fails.
const OVERALL_RANGES = {
  Excellent: [93, 99],
  Good: [79, 92],
  Average: [50, 78],
  'At-Risk': [25, 49],
};

// Students usually do a little better in recitation and projects than in exams.
// These offsets cancel out almost exactly across the weights.
const PART_OFFSET = { quizzes: 0, recitation: 3, projects: 4, termExam: -2 };

const PART_SPREAD = 5; // how far a student's part level sits from their overall level
const PERIOD_SPREAD = 5; // score-to-score noise within a half of the term
const SECOND_HALF_SHIFT = 6; // a student's change of pace in the second half

const MIDTERM_MISSING_RATE = 0.12;
const DUPLICATE_RATE = 0.01;

const clip = (x, min, max) => Math.min(max, Math.max(min, x));
const round = (x, digits) => Number(x.toFixed(digits));

// A made-up student: the eight inputs and the label, plus the hidden parts they
// came from (the tests use those to check the label follows the grading rules).
export function makeStudent(level, rng) {
  const [lo, hi] = OVERALL_RANGES[level];
  const overall = rng.uniform(lo, hi);
  const shift = rng.normal(0, SECOND_HALF_SHIFT);

  const firstHalf = {};
  const parts = {};
  for (const part of GRADING_PARTS) {
    const usual = overall + PART_OFFSET[part.key] + rng.normal(0, PART_SPREAD);
    firstHalf[part.key] = clip(usual + rng.normal(0, PERIOD_SPREAD), 0, 100);
    const secondHalf = clip(usual + shift + rng.normal(0, PERIOD_SPREAD), 0, 100);
    parts[part.key] = (firstHalf[part.key] + secondHalf) / 2;
  }

  const weighted = (scores) => GRADING_PARTS.reduce((sum, p) => sum + p.weight * scores[p.key], 0);
  const finalPercent = weighted(parts);
  const finalGrade = percentToGrade(finalPercent);
  const midtermPercent = weighted(firstHalf);

  // The adviser's running grade before the midterm exam: quizzes, recitation and
  // projects recorded so far, reweighted, from fewer scores than the midterm has.
  const early = (key) => clip(firstHalf[key] + rng.normal(0, 4), 0, 100);
  const earlyPercent =
    (0.3 * early('quizzes') + 0.2 * early('recitation') + 0.1 * early('projects')) / 0.6;

  const overallGrade = percentToGrade(overall);

  return {
    parts,
    finalPercent,
    finalGrade,
    row: {
      attendance_rate: round(clip(45 + 0.55 * overall + rng.normal(0, 6), 40, 100), 1),
      study_hours_week: round(clip(4 + 0.149 * (overall - 25) + rng.normal(0, 3.5), 0, 40), 1),
      prelim_grade: percentToGrade(earlyPercent),
      midterm_grade: rng.next() < MIDTERM_MISSING_RATE ? null : percentToGrade(midtermPercent),
      quiz_avg: round(firstHalf.quizzes, 1),
      activity_avg: round(firstHalf.projects, 1),
      prev_gwa: round(clip(0.7 * overallGrade + 0.6 + rng.normal(0, 0.35), 1, 5), 2),
      participation: clip(Math.round(firstHalf.recitation / 10 + rng.normal(0, 0.6)), 1, 10),
      [LABEL_COLUMN]: percentToRisk(finalPercent),
    },
  };
}

// How many students of each level, from the assumed mix (largest remainder, so
// the counts add up to exactly `rows`).
export function levelCounts(rows) {
  const exact = RISK_LEVELS.map((level) => rows * GRADE_MIX[level]);
  const counts = exact.map(Math.floor);
  const order = exact
    .map((value, i) => ({ i, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest);
  for (let k = 0; k < rows - counts.reduce((a, b) => a + b, 0); k++) counts[order[k].i]++;
  return counts;
}

export function generateDataset({ rows = 2000, seed = 2026 } = {}) {
  const rng = createRng(seed);
  const levels = shuffle(
    levelCounts(rows).flatMap((count, i) => Array(count).fill(RISK_LEVELS[i])),
    rng,
  );
  const students = levels.map((level) => makeStudent(level, rng).row);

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
      out: { type: 'string', default: 'data/synthetic-cc316-v2.csv' },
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
