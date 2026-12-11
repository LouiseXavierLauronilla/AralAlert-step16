import { describe, expect, it } from 'vitest';
import { validateTrainingRecords } from '../../src/ml/training-data.js';

const good = {
  attendance_rate: '92.5',
  study_hours_week: '10',
  prelim_grade: '1.75',
  midterm_grade: '',
  quiz_avg: '88',
  activity_avg: '90',
  prev_gwa: '1.80',
  participation: '8',
  risk_level: 'Good',
};

describe('validateTrainingRecords', () => {
  it('turns valid CSV text into numbers and allows a blank midterm grade', () => {
    const { rows, errors } = validateTrainingRecords([good]);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({
      attendance_rate: 92.5,
      midterm_grade: null,
      risk_level: 'Good',
    });
  });

  it('lists the columns that are missing from the file', () => {
    const { attendance_rate: _drop, ...noAttendance } = good;
    const result = validateTrainingRecords([noAttendance]);
    expect(result.missingColumns).toEqual(['attendance_rate']);
    expect(result.rows).toEqual([]);
  });

  it('reports bad values with their CSV line number and column', () => {
    const { rows, errors } = validateTrainingRecords([
      good,
      { ...good, attendance_rate: '120' },
      { ...good, quiz_avg: 'abc' },
      { ...good, prelim_grade: '' },
      { ...good, participation: '7.5' },
      { ...good, risk_level: 'Failing' },
    ]);
    expect(rows).toHaveLength(1);
    expect(errors).toEqual([
      { line: 3, column: 'attendance_rate', message: 'must be from 0 to 100' },
      { line: 4, column: 'quiz_avg', message: 'must be a number' },
      { line: 5, column: 'prelim_grade', message: 'is required' },
      { line: 6, column: 'participation', message: 'must be a whole number' },
      {
        line: 7,
        column: 'risk_level',
        message: 'must be one of Excellent, Good, Average, At-Risk',
      },
    ]);
  });
});
