import { describe, expect, it } from 'vitest';
import { evaluateOnUci, mapUciRecord, uciGradeToPh } from '../../scripts/validate-uci.js';
import { trainModel } from '../../src/ml/trainer.js';
import { generateDataset } from '../../scripts/generate-dataset.js';

describe('uciGradeToPh', () => {
  it('lines up the two passing marks: 10/20 becomes 3.00 and 20/20 becomes 1.00', () => {
    expect(uciGradeToPh(10)).toBe(3);
    expect(uciGradeToPh(15)).toBe(2);
    expect(uciGradeToPh(20)).toBe(1);
  });

  it('treats a failing UCI grade as 5.00', () => {
    expect(uciGradeToPh(9)).toBe(5);
    expect(uciGradeToPh(0)).toBe(5);
  });
});

const uciRow = { absences: '6', studytime: '2', G1: '15', G2: '14', G3: '16' };

describe('mapUciRecord', () => {
  it('maps the UCI columns we share and leaves the rest blank', () => {
    expect(mapUciRecord(uciRow)).toEqual({
      attendance_rate: 94,
      study_hours_week: 3.5,
      prelim_grade: 2,
      midterm_grade: 2.2,
      quiz_avg: null,
      activity_avg: null,
      prev_gwa: null,
      participation: null,
      risk_level: 'Good',
    });
  });

  it('never gives attendance below 0', () => {
    expect(mapUciRecord({ ...uciRow, absences: '150' }).attendance_rate).toBe(0);
  });
});

describe('evaluateOnUci', () => {
  const bundle = trainModel(generateDataset({ rows: 200, seed: 6 }), {
    grid: { nEstimators: [5], maxFeatures: [0.5], maxDepth: [4] },
    folds: 2,
  });

  it('scores the model on the mapped UCI students', () => {
    const records = [uciRow, { ...uciRow, G1: '6', G2: '5', G3: '4' }, { ...uciRow, G3: '20' }];
    const result = evaluateOnUci(bundle, records);
    expect(result.rows).toBe(3);
    expect(result.confusionMatrix.flat().reduce((s, v) => s + v, 0)).toBe(3);
    expect(Object.keys(result.labelCounts)).toEqual(['Excellent', 'Good', 'Average', 'At-Risk']);
  });
});
