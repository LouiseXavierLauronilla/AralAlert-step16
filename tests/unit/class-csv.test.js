import { describe, expect, it } from 'vitest';
import { MAX_ERRORS, MAX_ROWS, parseClassCsv } from '../../src/import/class-csv.js';

const HEADER =
  'student_no,first_name,last_name,attendance_rate,study_hours_week,prelim_grade,midterm_grade,quiz_avg,activity_avg,prev_gwa,participation';
const GOOD = '2024-0001,Maria,Santos,92.5,12,1.75,2.0,88,90,1.9,8';

const csv = (...lines) => `${[HEADER, ...lines].join('\n')}\n`;

describe('parseClassCsv', () => {
  it('reads a good file into students with numeric inputs', () => {
    const result = parseClassCsv(csv(GOOD, '2024-0002,Jose,Reyes,70,3,4.0,,55,60,3.1,3'));
    expect(result.errors).toEqual([]);
    expect(result.fileError).toBeNull();
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({
      line: 2,
      studentNo: '2024-0001',
      firstName: 'Maria',
      lastName: 'Santos',
      record: {
        attendance_rate: 92.5,
        study_hours_week: 12,
        prelim_grade: 1.75,
        midterm_grade: 2,
        quiz_avg: 88,
        activity_avg: 90,
        prev_gwa: 1.9,
        participation: 8,
      },
    });
    expect(result.rows[1].record.midterm_grade).toBeNull(); // blank midterm is allowed
    expect(result.rows[1].line).toBe(3);
  });

  it('copes with a BOM, Windows line endings and friendly header names', () => {
    const text =
      '﻿Student No,First Name,Last Name,Attendance Rate,Study Hours Week,Prelim Grade,Midterm Grade,Quiz Avg,Activity Avg,Prev GWA,Participation\r\n' +
      '2024-0001,Maria,Santos,92.5,12,1.75,2.0,88,90,1.9,8\r\n';
    const result = parseClassCsv(text);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(1);
  });

  it('accepts a file with no midterm_grade column at all', () => {
    const text =
      'student_no,first_name,last_name,attendance_rate,study_hours_week,prelim_grade,quiz_avg,activity_avg,prev_gwa,participation\n' +
      '2024-0001,Maria,Santos,92.5,12,1.75,88,90,1.9,8\n';
    const result = parseClassCsv(text);
    expect(result.errors).toEqual([]);
    expect(result.rows[0].record.midterm_grade).toBeNull();
  });

  it('lists every missing column and saves nothing', () => {
    const result = parseClassCsv('student_no,first_name\n2024-0001,Maria\n');
    expect(result.rows).toEqual([]);
    expect(result.missingColumns).toEqual(
      expect.arrayContaining(['last_name', 'attendance_rate', 'prelim_grade', 'participation']),
    );
    expect(result.missingColumns).not.toContain('midterm_grade');
  });

  it('ignores columns it does not know, such as a risk_level someone added', () => {
    const result = parseClassCsv(
      `${HEADER},remarks\n2024-0001,Maria,Santos,92.5,12,1.75,2.0,88,90,1.9,8,absent once\n`,
    );
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(1);
  });

  it('reports a wrong value by line and column', () => {
    const result = parseClassCsv(
      csv(
        GOOD,
        '2024-0002,Jose,Reyes,140,3,4.0,,55,60,3.1,3',
        '2024-0003,Ana,Cruz,80,3,4.0,,55,60,3.1,3',
      ),
    );
    expect(result.rows).toEqual([]); // all or nothing
    expect(result.errors).toEqual([
      { line: 3, column: 'attendance_rate', message: 'must be from 0 to 100' },
    ]);
  });

  it.each([
    ['abc', 'attendance_rate', 'must be a number'],
    ['', 'attendance_rate', 'is required'],
    ['0.5', 'prelim_grade', 'must be from 1 to 5'],
    ['7.5', 'participation', 'must be a whole number'],
    ['11', 'participation', 'must be from 1 to 10'],
  ])('rejects %j in %s: %s', (value, column, message) => {
    const header = HEADER.split(',');
    const cells = GOOD.split(',');
    cells[header.indexOf(column)] = value;
    const result = parseClassCsv(csv(cells.join(',')));
    expect(result.errors).toEqual([{ line: 2, column, message }]);
  });

  it('lets a percent sign through on percentage columns', () => {
    const result = parseClassCsv(csv('2024-0001,Maria,Santos,92.5%,12,1.75,2.0,88%,90%,1.9,8'));
    expect(result.errors).toEqual([]);
    expect(result.rows[0].record.attendance_rate).toBe(92.5);
    expect(result.rows[0].record.quiz_avg).toBe(88);
  });

  it('requires an id and both names', () => {
    const result = parseClassCsv(csv(',,,92.5,12,1.75,2.0,88,90,1.9,8'));
    expect(result.errors.map((e) => e.column)).toEqual(['student_no', 'first_name', 'last_name']);
  });

  it('rejects a student number used twice in the file', () => {
    const result = parseClassCsv(csv(GOOD, GOOD));
    expect(result.errors).toEqual([
      { line: 3, column: 'student_no', message: 'appears again (first on line 2)' },
    ]);
  });

  it('keeps line numbers right across blank lines', () => {
    const result = parseClassCsv(
      `${HEADER}\n\n${GOOD}\n\n2024-0002,Jose,Reyes,150,3,4.0,,55,60,3.1,3\n`,
    );
    expect(result.errors).toEqual([
      { line: 5, column: 'attendance_rate', message: 'must be from 0 to 100' },
    ]);
  });

  it('flags a row with the wrong number of values instead of guessing', () => {
    const result = parseClassCsv(csv(`${GOOD},extra`));
    expect(result.errors).toEqual([
      { line: 2, column: null, message: 'has 12 values but the header has 11' },
    ]);
  });

  it('gives a file-level message for an empty file, a header only, and broken quotes', () => {
    expect(parseClassCsv('').fileError).toMatch(/empty/i);
    expect(parseClassCsv('   \n').fileError).toMatch(/empty/i);
    expect(parseClassCsv(`${HEADER}\n`).fileError).toMatch(/no student rows/i);
    expect(parseClassCsv(`${HEADER}\n2024-0001,"Maria,Santos\n`).fileError).toMatch(/line 2/i);
    expect(parseClassCsv(undefined).fileError).toMatch(/empty/i);
  });

  it('refuses a repeated column name', () => {
    const result = parseClassCsv(`${HEADER},quiz_avg\n${GOOD},50\n`);
    expect(result.fileError).toMatch(/quiz_avg/);
  });

  it(`refuses more than ${MAX_ROWS} students`, () => {
    const lines = Array.from(
      { length: MAX_ROWS + 1 },
      (_, i) => `2024-${String(i).padStart(4, '0')},Maria,Santos,92.5,12,1.75,2.0,88,90,1.9,8`,
    );
    expect(parseClassCsv(csv(...lines)).fileError).toMatch(String(MAX_ROWS));
  });

  it(`stops listing after ${MAX_ERRORS} problems and says so`, () => {
    const lines = Array.from(
      { length: 150 },
      (_, i) => `2024-${String(i).padStart(4, '0')},Maria,Santos,999,12,1.75,2.0,88,90,1.9,8`,
    );
    const result = parseClassCsv(csv(...lines));
    expect(result.errors).toHaveLength(MAX_ERRORS);
    expect(result.errorsTruncated).toBe(true);
  });
});
