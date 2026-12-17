import { describe, expect, it } from 'vitest';
import {
  ASSUMPTIONS,
  GRADE_MIX,
  GRADING_PARTS,
  SUBJECT,
  SUBJECT_PROFILE,
  percentToGrade,
  percentToRisk,
} from '../../src/ml/subject.js';
import { RISK_LEVELS } from '../../src/ml/config.js';

describe('SUBJECT', () => {
  it('names the one subject the model is built for', () => {
    expect(SUBJECT.code).toBe('CC 316');
    expect(SUBJECT.name).toBe('Applications Development and Emerging Technologies');
    expect(SUBJECT.type).toBe('lecture');
  });

  it('says plainly that the grading system is a sample and not the official CTU rules', () => {
    expect(SUBJECT.status).toMatch(/sample grading system/i);
    expect(SUBJECT.status).toMatch(/not CTU’s official/i);
    expect(ASSUMPTIONS.length).toBeGreaterThan(0);
  });
});

describe('GRADING_PARTS (CTU lecture subjects)', () => {
  it('lists the four parts with their weights', () => {
    expect(GRADING_PARTS.map((p) => [p.key, p.weight])).toEqual([
      ['quizzes', 0.3],
      ['recitation', 0.2],
      ['projects', 0.1],
      ['termExam', 0.4],
    ]);
  });

  it('adds up to 100%', () => {
    const total = GRADING_PARTS.reduce((sum, p) => sum + p.weight, 0);
    expect(total).toBeCloseTo(1, 10);
  });
});

describe('percentToGrade (CTU transmutation table)', () => {
  it.each([
    [100, 1.0],
    [99, 1.1],
    [98, 1.2],
    [96, 1.4],
    [95, 1.5],
    [93, 1.6],
    [85, 2.0],
    [84, 2.1],
    [75, 2.5],
    [74, 2.6],
    [50, 3.0],
    [49, 3.1],
    [20, 4.0],
    [19, 4.1],
    [0, 5.0],
  ])('turns %i%% into %f', (percent, grade) => {
    expect(percentToGrade(percent)).toBe(grade);
  });

  it('puts 94%, which the table we were given skips, in the 1.6 band', () => {
    expect(percentToGrade(94)).toBe(1.6);
  });

  it('spreads a band evenly, to one decimal', () => {
    expect(percentToGrade(89)).toBe(1.8);
    expect(percentToGrade(80)).toBe(2.3);
  });

  it('rounds a percentage like 89.6 to the nearest whole number first', () => {
    expect(percentToGrade(89.6)).toBe(percentToGrade(90));
    expect(percentToGrade(89.4)).toBe(percentToGrade(89));
  });

  it('never gives a worse grade to a higher percentage', () => {
    let previous = percentToGrade(0);
    for (let percent = 1; percent <= 100; percent++) {
      const grade = percentToGrade(percent);
      expect(grade).toBeLessThanOrEqual(previous);
      previous = grade;
    }
  });

  it('rejects a percentage outside 0 to 100', () => {
    expect(() => percentToGrade(-1)).toThrow(RangeError);
    expect(() => percentToGrade(100.6)).toThrow(RangeError);
    expect(() => percentToGrade(Number.NaN)).toThrow(RangeError);
  });
});

describe('percentToRisk', () => {
  it.each([
    [100, 'Excellent'],
    [93, 'Excellent'],
    [92, 'Good'],
    [79, 'Good'],
    [78, 'Average'],
    [50, 'Average'],
    [49, 'At-Risk'],
    [0, 'At-Risk'],
  ])('puts %i%% in %s', (percent, level) => {
    expect(percentToRisk(percent)).toBe(level);
  });
});

describe('GRADE_MIX (assumed share of students at each level)', () => {
  it('has a share for every risk level', () => {
    expect(Object.keys(GRADE_MIX).sort()).toEqual([...RISK_LEVELS].sort());
  });

  it('adds up to 100%', () => {
    const total = Object.values(GRADE_MIX).reduce((sum, share) => sum + share, 0);
    expect(total).toBeCloseTo(1, 10);
  });

  it('looks like a real class: most students are Good or Average, few fail', () => {
    expect(GRADE_MIX.Good + GRADE_MIX.Average).toBeGreaterThan(0.6);
    expect(GRADE_MIX['At-Risk']).toBeLessThan(0.25);
    expect(GRADE_MIX['At-Risk']).toBeGreaterThan(0.05);
    expect(GRADE_MIX.Excellent).toBeLessThan(0.2);
  });
});

describe('SUBJECT_PROFILE (what the model file stores)', () => {
  it('carries the subject, its grading parts, the assumed grade mix and the assumptions', () => {
    expect(SUBJECT_PROFILE).toEqual({
      ...SUBJECT,
      gradingParts: GRADING_PARTS,
      gradeMix: GRADE_MIX,
      assumptions: ASSUMPTIONS,
    });
  });
});
