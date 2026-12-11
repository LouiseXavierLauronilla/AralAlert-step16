import { describe, expect, it } from 'vitest';
import {
  fitPreprocessor,
  median,
  quantile,
  removeDuplicates,
  rowsToMatrix,
  transform,
} from '../../src/ml/preprocessing.js';

describe('median', () => {
  it('finds the middle value, ignoring missing ones', () => {
    expect(median([3, 1, null, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('quantile', () => {
  it('interpolates between sorted values', () => {
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(quantile([1, 2, 3, 4], 0.75)).toBe(3.25);
  });
});

describe('removeDuplicates', () => {
  it('keeps the first copy of each identical row and counts the rest', () => {
    const rows = [
      { a: 1, b: 2 },
      { a: 1, b: 2 },
      { a: 1, b: 3 },
    ];
    const { rows: kept, removed } = removeDuplicates(rows, ['a', 'b']);
    expect(kept).toEqual([
      { a: 1, b: 2 },
      { a: 1, b: 3 },
    ]);
    expect(removed).toBe(1);
  });
});

describe('rowsToMatrix', () => {
  it('turns rows into number arrays and blanks into null', () => {
    const X = rowsToMatrix(
      [
        { a: '1.5', b: '' },
        { a: 2, b: null },
      ],
      ['a', 'b'],
    );
    expect(X).toEqual([
      [1.5, null],
      [2, null],
    ]);
  });
});

describe('fitPreprocessor and transform', () => {
  const train = [[1], [2], [3], [4], [100], [null]];
  const params = fitPreprocessor(train);

  it('learns each column median from the values that are present', () => {
    expect(params.medians).toEqual([3]);
  });

  it('learns IQR limits from the training data', () => {
    // Q1 = 2, Q3 = 4, IQR = 2, so limits are 2 - 3 = -1 and 4 + 3 = 7
    expect(params.lower).toEqual([-1]);
    expect(params.upper).toEqual([7]);
  });

  it('fills missing values with the median before scaling', () => {
    const [[filled]] = transform([[null]], params);
    const [[three]] = transform([[3]], params);
    expect(filled).toBe(three);
  });

  it('caps outliers at the IQR limit before scaling', () => {
    const [[capped]] = transform([[100]], params);
    const [[seven]] = transform([[7]], params);
    expect(capped).toBe(seven);
  });

  it('standardizes the training data to mean 0 and standard deviation 1', () => {
    const X = transform(train, params).map((r) => r[0]);
    const mean = X.reduce((s, x) => s + x, 0) / X.length;
    const sd = Math.sqrt(X.reduce((s, x) => s + (x - mean) ** 2, 0) / X.length);
    expect(mean).toBeCloseTo(0, 10);
    expect(sd).toBeCloseTo(1, 10);
  });

  it('does not divide by zero when a column never changes', () => {
    const flat = fitPreprocessor([[5], [5], [5]]);
    expect(transform([[5]], flat)).toEqual([[0]]);
  });

  it('gives the same result after the parameters go through JSON', () => {
    const restored = JSON.parse(JSON.stringify(params));
    expect(transform([[2.5], [null], [50]], restored)).toEqual(
      transform([[2.5], [null], [50]], params),
    );
  });
});
