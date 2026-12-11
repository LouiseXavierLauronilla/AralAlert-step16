import { describe, expect, it } from 'vitest';
import { permutationImportance } from '../../src/ml/importance.js';
import { createRng } from '../../src/ml/random.js';

// A model that only looks at the first feature: class 1 when it is positive.
const predict = (X) => X.map((row) => (row[0] > 0 ? 1 : 0));

const rng = createRng(4);
const X = Array.from({ length: 200 }, () => [rng.normal(), rng.normal()]);
const y = X.map((row) => (row[0] > 0 ? 1 : 0));

describe('permutationImportance', () => {
  const result = permutationImportance({ predict, X, y, nClasses: 2, rng: createRng(5) });

  it('gives one result per feature', () => {
    expect(result.map((r) => r.feature)).toEqual([0, 1]);
  });

  it('shows a large macro F1 drop for the feature the model uses', () => {
    expect(result[0].importance).toBeGreaterThan(0.3);
  });

  it('shows no drop for a feature the model ignores', () => {
    expect(result[1].importance).toBe(0);
  });

  it('does not change the data it was given', () => {
    const copy = X.map((row) => [...row]);
    permutationImportance({ predict, X, y, nClasses: 2, rng: createRng(5) });
    expect(X).toEqual(copy);
  });
});
