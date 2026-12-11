import { describe, expect, it } from 'vitest';
import {
  accuracy,
  classReport,
  confusionMatrix,
  macroF1,
  stratifiedKFold,
  stratifiedSplit,
} from '../../src/ml/metrics.js';
import { createRng } from '../../src/ml/random.js';

const yTrue = [0, 0, 1, 1, 2, 2];
const yPred = [0, 1, 1, 1, 2, 0];

describe('scores', () => {
  it('counts the share of correct predictions', () => {
    expect(accuracy(yTrue, yPred)).toBeCloseTo(4 / 6);
  });

  it('builds a confusion matrix with true classes as rows', () => {
    expect(confusionMatrix(yTrue, yPred, 3)).toEqual([
      [1, 1, 0],
      [0, 2, 0],
      [1, 0, 1],
    ]);
  });

  it('computes precision, recall and F1 per class', () => {
    const report = classReport(yTrue, yPred, 3);
    expect(report[0]).toMatchObject({ precision: 0.5, recall: 0.5, f1: 0.5, support: 2 });
    expect(report[1].precision).toBeCloseTo(2 / 3);
    expect(report[1].recall).toBe(1);
    expect(report[1].f1).toBeCloseTo(0.8);
    expect(report[2]).toMatchObject({ precision: 1, recall: 0.5, support: 2 });
  });

  it('scores a class that is never predicted as 0 instead of dividing by zero', () => {
    const report = classReport([0, 1], [0, 0], 2);
    expect(report[1]).toMatchObject({ precision: 0, recall: 0, f1: 0 });
  });

  it('averages F1 over classes equally for macro F1', () => {
    const f1s = classReport(yTrue, yPred, 3).map((c) => c.f1);
    expect(macroF1(yTrue, yPred, 3)).toBeCloseTo((f1s[0] + f1s[1] + f1s[2]) / 3);
  });
});

const y = [...Array(40).fill(0), ...Array(40).fill(1), ...Array(20).fill(2)];

describe('stratifiedSplit', () => {
  const { trainIdx, testIdx } = stratifiedSplit(y, 0.2, createRng(1));

  it('puts every row in exactly one side', () => {
    expect([...trainIdx, ...testIdx].sort((a, b) => a - b)).toEqual(y.map((_, i) => i));
  });

  it('keeps the class mix the same in the test set', () => {
    const count = (c) => testIdx.filter((i) => y[i] === c).length;
    expect([count(0), count(1), count(2)]).toEqual([8, 8, 4]);
  });

  it('gives the same split for the same seed', () => {
    expect(stratifiedSplit(y, 0.2, createRng(1))).toEqual({ trainIdx, testIdx });
  });
});

describe('stratifiedKFold', () => {
  const folds = stratifiedKFold(y, 5, createRng(2));

  it('makes k folds whose test parts cover every row once', () => {
    expect(folds).toHaveLength(5);
    const allTest = folds.flatMap((f) => f.testIdx).sort((a, b) => a - b);
    expect(allTest).toEqual(y.map((_, i) => i));
  });

  it('never puts a row in both the train and test part of one fold', () => {
    for (const { trainIdx, testIdx } of folds) {
      const test = new Set(testIdx);
      expect(trainIdx.some((i) => test.has(i))).toBe(false);
      expect(trainIdx.length + testIdx.length).toBe(y.length);
    }
  });

  it('keeps the class mix in every fold', () => {
    for (const { testIdx } of folds) {
      const count = (c) => testIdx.filter((i) => y[i] === c).length;
      expect([count(0), count(1), count(2)]).toEqual([8, 8, 4]);
    }
  });
});
