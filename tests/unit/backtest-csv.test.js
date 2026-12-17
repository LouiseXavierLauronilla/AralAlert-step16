import { describe, expect, it } from 'vitest';
import { parseBacktestCsv } from '../../src/import/backtest-csv.js';
import { backtestCsvTemplate } from '../../src/import/template.js';

const HEADER =
  'attendance_rate,study_hours_week,prelim_grade,midterm_grade,quiz_avg,activity_avg,prev_gwa,participation,final_grade';
const GOOD = '95,14,1.75,2.0,90,92,1.9,9,1.75';
const csv = (...lines) => `${[HEADER, ...lines].join('\n')}\n`;

describe('parseBacktestCsv', () => {
  it('reads the eight inputs and the final grade of each student', () => {
    const parsed = parseBacktestCsv(csv(GOOD));
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toEqual([
      {
        line: 2,
        finalGrade: 1.75,
        record: {
          attendance_rate: 95,
          study_hours_week: 14,
          prelim_grade: 1.75,
          midterm_grade: 2,
          quiz_avg: 90,
          activity_avg: 92,
          prev_gwa: 1.9,
          participation: 9,
        },
      },
    ]);
  });

  it('accepts the template it hands out', () => {
    const parsed = parseBacktestCsv(backtestCsvTemplate());
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[1].record.midterm_grade).toBeNull();
  });

  it('allows a blank midterm grade, like the class import does', () => {
    const parsed = parseBacktestCsv(csv('70,4,3.5,,55,60,3.1,3,3.5'));
    expect(parsed.rows[0].record.midterm_grade).toBeNull();
  });

  it('never reads names or student numbers, even when the file has them', () => {
    const text = `student_no,first_name,last_name,${HEADER}\n2024-0001,Maria,Santos,${GOOD}\n`;
    const parsed = parseBacktestCsv(text);
    expect(parsed.errors).toEqual([]);
    expect(JSON.stringify(parsed.rows)).not.toMatch(/Maria|Santos|2024-0001/);
  });

  it('asks for the final grade when that column is missing', () => {
    const text = `${HEADER.replace(',final_grade', '')}\n95,14,1.75,2.0,90,92,1.9,9\n`;
    expect(parseBacktestCsv(text).missingColumns).toEqual(['final_grade']);
  });

  it('lists a bad final grade and a bad input by line and column, and returns no rows', () => {
    const parsed = parseBacktestCsv(
      csv(GOOD, '95,14,1.75,2.0,90,92,1.9,9,6', '150,14,1.75,2.0,90,92,1.9,9,INC'),
    );
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors).toEqual([
      { line: 3, column: 'final_grade', message: 'must be from 1 to 5' },
      { line: 4, column: 'attendance_rate', message: 'must be from 0 to 100' },
      { line: 4, column: 'final_grade', message: 'must be a number' },
    ]);
  });

  it('flags a row with the wrong number of values', () => {
    const parsed = parseBacktestCsv(csv(GOOD, '95,14,1.75'));
    expect(parsed.errors[0]).toMatchObject({ line: 3, column: null });
    expect(parsed.errors[0].message).toMatch(/3 values but the header has 9/);
  });

  it('explains an empty file, a header without rows and a repeated column', () => {
    expect(parseBacktestCsv('').fileError).toBe('The file is empty.');
    expect(parseBacktestCsv(`${HEADER}\n`).fileError).toMatch(/no student rows/);
    expect(parseBacktestCsv(`${HEADER},final_grade\n${GOOD},1.5\n`).fileError).toMatch(
      /final_grade appears more than once/,
    );
  });

  it('refuses a file with more than 500 students', () => {
    const parsed = parseBacktestCsv(csv(...Array(501).fill(GOOD)));
    expect(parsed.fileError).toMatch(/more than 500/);
  });

  it('explains a file that is not valid CSV', () => {
    expect(parseBacktestCsv(csv('"95,14')).fileError).toMatch(/could not be read as CSV/);
  });

  it('stops listing after 100 problems and says so', () => {
    const parsed = parseBacktestCsv(csv(...Array(150).fill('95,14,1.75,2.0,90,92,1.9,9,9')));
    expect(parsed.errors).toHaveLength(100);
    expect(parsed.errorsTruncated).toBe(true);
  });
});
