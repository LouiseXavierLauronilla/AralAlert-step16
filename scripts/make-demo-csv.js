// Makes the demo class files in demo/ (all students are made up):
//   BSIT-3C-week1.csv                  a clean file for a new section
//   BSIT-3C-week1-one-wrong-row.csv    the same file with one bad value, to show the error list
//   BSIT-3C-week2.csv                  the same students a week later: some recover, some slip
//
// Usage: node scripts/make-demo-csv.js

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ID_COLUMNS } from '../src/import/class-csv.js';
import { FEATURE_NAMES, LABEL_COLUMN } from '../src/ml/config.js';
import { createRng, shuffle } from '../src/ml/random.js';
import { ROOT_DIR } from '../src/paths.js';
import { FIRST_NAMES, LAST_NAMES } from '../src/seed.js';
import { generateDataset } from './generate-dataset-v1.js';

const SEED = 3030; // not the training seed (2026) or the seed-data seed (2027)
const MIX = { Excellent: 5, Good: 10, Average: 8, 'At-Risk': 7 };
const WRONG_ROW_INDEX = 5; // the sixth student gets an attendance of 140%

// Position in week 1 -> how far the student's numbers move (positive recovers, negative slips).
const WEEK2_CHANGES = new Map([
  [3, 2],
  [6, 1],
  [13, 1],
  [1, 1],
  [4, -2],
  [9, -2],
  [12, -1],
  [0, -1],
  [14, -1],
]);

const hasValue = (value) => value !== '' && value !== null && value !== undefined;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const round = (value, places) => Number(value.toFixed(places));

function shiftInputs(row, steps) {
  const next = { ...row };
  next.attendance_rate = round(clamp(row.attendance_rate + 10 * steps, 0, 100), 1);
  next.study_hours_week = round(clamp(row.study_hours_week + 3 * steps, 0, 40), 1);
  next.quiz_avg = round(clamp(row.quiz_avg + 8 * steps, 0, 100), 1);
  next.activity_avg = round(clamp(row.activity_avg + 8 * steps, 0, 100), 1);
  next.prelim_grade = round(clamp(row.prelim_grade - 0.4 * steps, 1, 5), 2);
  if (hasValue(row.midterm_grade)) {
    next.midterm_grade = round(clamp(row.midterm_grade - 0.4 * steps, 1, 5), 2);
  }
  return next;
}

const COLUMNS = [...ID_COLUMNS, ...FEATURE_NAMES];
const toCsv = (rows) =>
  `${[COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((c) => r[c] ?? '').join(','))].join('\n')}\n`;

export function buildDemoFiles() {
  const rng = createRng(SEED);
  const generated = generateDataset({ rows: 300, seed: SEED });
  const picked = [];
  for (const [level, wanted] of Object.entries(MIX)) {
    picked.push(...generated.filter((r) => r[LABEL_COLUMN] === level).slice(0, wanted));
  }

  const used = new Set();
  const week1 = shuffle(picked, rng).map((row, i) => {
    let first;
    let last;
    do {
      first = FIRST_NAMES[rng.int(FIRST_NAMES.length)];
      last = LAST_NAMES[rng.int(LAST_NAMES.length)];
    } while (used.has(`${first} ${last}`));
    used.add(`${first} ${last}`);
    return {
      student_no: `2024-${9001 + i}`,
      first_name: first,
      last_name: last,
      ...Object.fromEntries(FEATURE_NAMES.map((name) => [name, row[name]])),
    };
  });

  // A week later, so the list changes when it is rebuilt: a few students recover, a few
  // slip (by position in week 1, all numbers made up), and the missing midterm grades arrive.
  const week2 = week1.map((row, i) => {
    const change = WEEK2_CHANGES.get(i);
    const next = change ? shiftInputs(row, change) : { ...row };
    if (!hasValue(next.midterm_grade)) next.midterm_grade = row.prelim_grade;
    return next;
  });

  const wrong = week1.map((row, i) =>
    i === WRONG_ROW_INDEX ? { ...row, attendance_rate: 140 } : row,
  );

  return {
    'BSIT-3C-week1.csv': toCsv(week1),
    'BSIT-3C-week1-one-wrong-row.csv': toCsv(wrong),
    'BSIT-3C-week2.csv': toCsv(week2),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = path.join(ROOT_DIR, 'demo');
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(buildDemoFiles())) {
    writeFileSync(path.join(dir, name), text);
    console.log(`Wrote demo/${name}`);
  }
}
