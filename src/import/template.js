// The CSV template an adviser downloads: the right header and three made-up
// students, so the layout is clear. The importer accepts it as it is.

import { FEATURE_NAMES } from '../ml/config.js';
import { FINAL_GRADE_COLUMN } from './backtest-csv.js';
import { ID_COLUMNS } from './class-csv.js';

const EXAMPLES = [
  ['2024-0001', 'Maria', 'Santos', 95, 14, 1.75, 2.0, 90, 92, 1.9, 9],
  ['2024-0002', 'Jose', 'Reyes', 70, 4, 3.5, '', 55, 60, 3.1, 3],
  ['2024-0003', 'Ana', 'Cruz', 85, 10, 2.5, 2.75, 78, 80, 2.5, 6],
];

export function classCsvTemplate() {
  const lines = [[...ID_COLUMNS, ...FEATURE_NAMES], ...EXAMPLES];
  return `${lines.map((line) => line.join(',')).join('\n')}\n`;
}

// The back-test file: the same eight inputs plus the grade the student really got.
// No names or student numbers, because the back-test does not need them.
const BACKTEST_EXAMPLES = [
  [95, 14, 1.75, 2.0, 90, 92, 1.9, 9, 1.75],
  [70, 4, 3.5, '', 55, 60, 3.1, 3, 3.5],
  [85, 10, 2.5, 2.75, 78, 80, 2.5, 6, 2.5],
];

export function backtestCsvTemplate() {
  const lines = [[...FEATURE_NAMES, FINAL_GRADE_COLUMN], ...BACKTEST_EXAMPLES];
  return `${lines.map((line) => line.join(',')).join('\n')}\n`;
}
