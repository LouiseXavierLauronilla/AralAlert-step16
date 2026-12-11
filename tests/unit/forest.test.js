import { describe, expect, it } from 'vitest';
import { decideClass, predictForest, trainForest, voteShares } from '../../src/ml/forest.js';
import { createRng } from '../../src/ml/random.js';

const rng = createRng(21);
const X = Array.from({ length: 200 }, () => [rng.normal(), rng.normal(), rng.normal()]);
// Three classes from the first two features; the third is noise.
const y = X.map(([a, b]) => (a + b < -0.5 ? 0 : a + b < 0.5 ? 1 : 2));
const options = { nClasses: 3, nEstimators: 25, maxFeatures: 0.7, maxDepth: 6, seed: 5 };

describe('trainForest', () => {
  const forest = trainForest(X, y, options);

  it('grows the requested number of trees', () => {
    expect(forest.trees).toHaveLength(25);
  });

  it('gives the same forest for the same seed', () => {
    expect(trainForest(X, y, options)).toEqual(forest);
  });

  it('gives a different forest for a different seed', () => {
    expect(trainForest(X, y, { ...options, seed: 6 })).not.toEqual(forest);
  });

  it('fits the training data well', () => {
    const pred = predictForest(forest, X);
    const correct = pred.filter((p, i) => p === y[i]).length;
    expect(correct / y.length).toBeGreaterThan(0.9);
  });

  it('survives a trip through JSON unchanged', () => {
    const restored = JSON.parse(JSON.stringify(forest));
    expect(predictForest(restored, X)).toEqual(predictForest(forest, X));
  });
});

describe('voteShares', () => {
  const forest = trainForest(X, y, options);

  it('gives one share per class, adding up to 1', () => {
    for (const shares of voteShares(forest, X.slice(0, 20))) {
      expect(shares).toHaveLength(3);
      expect(shares.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 10);
    }
  });

  it('counts the vote of every tree, including the first', () => {
    const twoTrees = { nClasses: 2, trees: [{ v: 0 }, { v: 1 }] };
    expect(voteShares(twoTrees, [[0]])).toEqual([[0.5, 0.5]]);
  });
});

describe('predictForest', () => {
  it('picks the class with the most votes', () => {
    const forest = { nClasses: 3, trees: [{ v: 2 }, { v: 2 }, { v: 0 }] };
    expect(predictForest(forest, [[0]])).toEqual([2]);
  });

  it('breaks a tied vote toward the riskier class', () => {
    const forest = { nClasses: 4, trees: [{ v: 3 }, { v: 1 }] };
    expect(predictForest(forest, [[0]])).toEqual([3]);
  });
});

describe('decideClass', () => {
  it('picks the most-voted class when the At-Risk share is below the threshold', () => {
    expect(decideClass([0.1, 0.5, 0.1, 0.3], 0.35)).toBe(1);
  });

  it('flags At-Risk (the last class) once its share reaches the threshold', () => {
    expect(decideClass([0.1, 0.45, 0.1, 0.35], 0.35)).toBe(3);
  });

  it('acts like a plain majority vote with the default threshold of 0.5', () => {
    expect(decideClass([0.2, 0.4, 0.1, 0.3])).toBe(1);
    expect(decideClass([0.1, 0.2, 0.2, 0.5])).toBe(3);
  });
});

describe('predictForest with an At-Risk threshold', () => {
  it('applies the threshold to every row', () => {
    const forest = { nClasses: 4, trees: [{ v: 1 }, { v: 1 }, { v: 3 }] };
    expect(predictForest(forest, [[0]])).toEqual([1]);
    expect(predictForest(forest, [[0]], 0.3)).toEqual([3]);
  });
});
