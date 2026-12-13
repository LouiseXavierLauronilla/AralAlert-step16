// Makes the demo class files in demo/ (all students are made up):
//   BSIT-3C-week1.csv                  a clean file for a new section
//   BSIT-3C-week1-one-wrong-row.csv    the same file with one bad value, to show the error list
//   BSIT-3C-week2.csv                  the same students a week later, to show the list being rebuilt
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
import { generateDataset } from './generate-dataset.js';

const SEED = 3030; // not the training seed (2026) or the seed-data seed (2027)
const MIX = { Excellent: 5, Good: 10, Average: 8, 'At-Risk': 7 };
const WRONG_ROW_INDEX = 5; // the sixth student gets an attendance of 140%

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

  // A week later: a few students slip, a few recover, and midterm grades arrive.
  const week2 = week1.map((row, i) => {
    const next = { ...row };
    if (i % 5 === 0) {
      next.attendance_rate = Number(Math.max(0, row.attendance_rate - 18).toFixed(1));
      next.quiz_avg = Number(Math.max(0, row.quiz_avg - 12).toFixed(1));
    } else if (i % 7 === 0) {
      next.attendance_rate = Number(Math.min(100, row.attendance_rate + 8).toFixed(1));
      next.quiz_avg = Number(Math.min(100, row.quiz_avg + 6).toFixed(1));
    }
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
