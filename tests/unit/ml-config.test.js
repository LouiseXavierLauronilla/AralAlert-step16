import { describe, expect, it } from 'vitest';
import { FEATURES, RISK_BANDS, RISK_LEVELS, gradeToRisk } from '../../src/ml/config.js';

describe('risk levels', () => {
  it('lists the four levels from best to worst', () => {
    expect(RISK_LEVELS).toEqual(['Excellent', 'Good', 'Average', 'At-Risk']);
  });

  it('lists the eight input features in a fixed order', () => {
    expect(FEATURES.map((f) => f.name)).toEqual([
      'attendance_rate',
      'study_hours_week',
      'prelim_grade',
      'midterm_grade',
      'quiz_avg',
      'activity_avg',
      'prev_gwa',
      'participation',
    ]);
  });
});

describe('gradeToRisk', () => {
  it.each([
    [1.0, 'Excellent'],
    [1.5, 'Excellent'],
    [1.75, 'Good'],
    [2.25, 'Good'],
    [2.5, 'Average'],
    [3.0, 'Average'],
    [3.25, 'At-Risk'],
    [5.0, 'At-Risk'],
  ])('maps the official grade %s to %s', (grade, level) => {
    expect(gradeToRisk(grade)).toBe(level);
  });

  it('rounds a computed grade to the nearest 0.25 step inside the passing range', () => {
    expect(gradeToRisk(1.6)).toBe('Excellent');
    expect(gradeToRisk(1.63)).toBe('Good');
    expect(gradeToRisk(2.37)).toBe('Good');
    expect(gradeToRisk(2.38)).toBe('Average');
  });

  it('treats any grade above 3.00 as At-Risk, even one that would round down to 3.00', () => {
    expect(gradeToRisk(3.01)).toBe('At-Risk');
  });

  it('rejects grades outside 1.00 to 5.00', () => {
    expect(() => gradeToRisk(0.5)).toThrow(RangeError);
    expect(() => gradeToRisk(5.5)).toThrow(RangeError);
    expect(() => gradeToRisk(Number.NaN)).toThrow(RangeError);
  });
});

describe('RISK_BANDS', () => {
  it('words each level for students and advisers without saying anyone will fail', () => {
    expect(RISK_BANDS.map((b) => [b.level, b.meaning, b.range])).toEqual([
      ['Excellent', 'On track for honors', '1.00–1.50'],
      ['Good', 'Doing well', '1.75–2.25'],
      ['Average', 'Passing, but close to the line', '2.50–3.00'],
      ['At-Risk', 'Needs attention', 'Above 3.00'],
    ]);
    for (const band of RISK_BANDS) expect(band.meaning).not.toMatch(/fail/i);
  });
});
