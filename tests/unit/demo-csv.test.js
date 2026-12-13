import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseClassCsv } from '../../src/import/class-csv.js';
import { ROOT_DIR } from '../../src/paths.js';
import { buildDemoFiles } from '../../scripts/make-demo-csv.js';

const read = (name) => readFileSync(path.join(ROOT_DIR, 'demo', name), 'utf8');

describe('demo class files', () => {
  it('match what the script makes, so they can be rebuilt at any time', () => {
    for (const [name, text] of Object.entries(buildDemoFiles())) {
      expect(read(name), name).toBe(text);
    }
  });

  it('week 1 is a clean file of 30 students that cannot clash with the seeded numbers', () => {
    const result = parseClassCsv(read('BSIT-3C-week1.csv'));
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(30);
    expect(result.rows.every((r) => /^2024-9\d{3}$/.test(r.studentNo))).toBe(true);
  });

  it('the wrong-row file has exactly one problem, on line 7', () => {
    const result = parseClassCsv(read('BSIT-3C-week1-one-wrong-row.csv'));
    expect(result.errors).toEqual([
      { line: 7, column: 'attendance_rate', message: 'must be from 0 to 100' },
    ]);
  });

  it('week 2 has the same students with some changed values', () => {
    const one = parseClassCsv(read('BSIT-3C-week1.csv')).rows;
    const two = parseClassCsv(read('BSIT-3C-week2.csv')).rows;
    expect(two.map((r) => r.studentNo)).toEqual(one.map((r) => r.studentNo));
    expect(
      two.filter((r, i) => r.record.quiz_avg !== one[i].record.quiz_avg).length,
    ).toBeGreaterThan(3);
  });
});
