import { describe, expect, it } from 'vitest';
import { FEATURES, RISK_LEVELS } from '../../src/ml/config.js';
import { createRng } from '../../src/ml/random.js';
import { GRADE_MIX, GRADING_PARTS, percentToGrade, percentToRisk } from '../../src/ml/subject.js';
import { generateDataset, makeStudent, toCsv } from '../../scripts/generate-dataset.js';

const rows = generateDataset({ rows: 2000, seed: 11 });

function mean(values) {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

describe('generateDataset', () => {
  it('makes the requested number of students plus about 1% duplicate rows', () => {
    expect(rows.length).toBeGreaterThanOrEqual(2000);
    expect(rows.length).toBeLessThanOrEqual(2020);
  });

  it('is the same every time for the same seed', () => {
    expect(generateDataset({ rows: 50, seed: 5 })).toEqual(generateDataset({ rows: 50, seed: 5 }));
  });

  it('keeps every value inside its allowed range', () => {
    for (const row of rows) {
      for (const f of FEATURES) {
        const v = row[f.name];
        if (v === null) {
          expect(f.optional).toBe(true);
          continue;
        }
        expect(v).toBeGreaterThanOrEqual(f.min);
        expect(v).toBeLessThanOrEqual(f.max);
      }
      expect(RISK_LEVELS).toContain(row.risk_level);
    }
  });

  it('follows the assumed mix of final grades instead of a quarter in each level', () => {
    for (const level of RISK_LEVELS) {
      const share = rows.filter((r) => r.risk_level === level).length / rows.length;
      expect(share).toBeGreaterThan(GRADE_MIX[level] - 0.05);
      expect(share).toBeLessThan(GRADE_MIX[level] + 0.05);
    }
  });

  it('leaves the midterm grade blank for some students, as before midterms', () => {
    const missing = rows.filter((r) => r.midterm_grade === null).length / rows.length;
    expect(missing).toBeGreaterThan(0.05);
    expect(missing).toBeLessThan(0.2);
  });

  it('gives At-Risk students lower attendance and a weaker early-term grade than Excellent students', () => {
    const atRisk = rows.filter((r) => r.risk_level === 'At-Risk');
    const excellent = rows.filter((r) => r.risk_level === 'Excellent');
    expect(mean(atRisk.map((r) => r.attendance_rate))).toBeLessThan(
      mean(excellent.map((r) => r.attendance_rate)) - 10,
    );
    expect(mean(atRisk.map((r) => r.prelim_grade))).toBeGreaterThan(
      mean(excellent.map((r) => r.prelim_grade)) + 1,
    );
  });

  it('does not make the midterm grade a perfect copy of the final grade', () => {
    const students = Array.from({ length: 400 }, (_, i) =>
      makeStudent(RISK_LEVELS[i % 4], createRng(100 + i)),
    ).filter((s) => s.row.midterm_grade !== null);
    const different = students.filter(
      (s) => Math.abs(s.row.midterm_grade - s.finalGrade) >= 0.1,
    ).length;
    expect(different / students.length).toBeGreaterThan(0.5);
  });
});

describe('makeStudent', () => {
  const students = Array.from({ length: 300 }, (_, i) =>
    makeStudent(RISK_LEVELS[i % 4], createRng(i + 1)),
  );

  it('works out the final percentage from the subject’s grading parts and their weights', () => {
    for (const s of students) {
      const expected = GRADING_PARTS.reduce((sum, p) => sum + p.weight * s.parts[p.key], 0);
      expect(s.finalPercent).toBeCloseTo(expected, 8);
    }
  });

  it('labels the student by the grade that percentage turns into', () => {
    for (const s of students) {
      expect(s.finalGrade).toBe(percentToGrade(s.finalPercent));
      expect(s.row.risk_level).toBe(percentToRisk(s.finalPercent));
    }
  });

  it('keeps every grading part between 0 and 100', () => {
    for (const s of students) {
      for (const part of GRADING_PARTS) {
        expect(s.parts[part.key]).toBeGreaterThanOrEqual(0);
        expect(s.parts[part.key]).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe('toCsv', () => {
  it('writes a header and leaves missing values empty', () => {
    const csv = toCsv([{ ...rows[0], midterm_grade: null }]);
    const [header, line] = csv.trim().split('\n');
    expect(header).toBe([...FEATURES.map((f) => f.name), 'risk_level'].join(','));
    expect(line.split(',')[3]).toBe('');
  });
});
