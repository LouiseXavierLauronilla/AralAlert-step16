import { describe, expect, it } from 'vitest';
import { predictLogistic, probabilitiesLogistic, trainLogistic } from '../../src/ml/logistic.js';
import { createRng } from '../../src/ml/random.js';

const rng = createRng(31);
const X = Array.from({ length: 300 }, () => [rng.normal(), rng.normal()]);
// Three bands along one direction, like the risk levels along a grade.
const y = X.map(([a, b]) => (a + b < -0.7 ? 0 : a + b < 0.7 ? 1 : 2));
const model = trainLogistic(X, y, { nClasses: 3 });

describe('trainLogistic', () => {
  it('learns banded classes, including the middle one', () => {
    const pred = predictLogistic(model, X);
    const accuracy = pred.filter((p, i) => p === y[i]).length / y.length;
    expect(accuracy).toBeGreaterThan(0.9);
    expect(pred.filter((p) => p === 1).length).toBeGreaterThan(50);
  });

  it('gives the same model every time', () => {
    expect(trainLogistic(X, y, { nClasses: 3 })).toEqual(model);
  });

  it('survives a trip through JSON unchanged', () => {
    const restored = JSON.parse(JSON.stringify(model));
    expect(predictLogistic(restored, X)).toEqual(predictLogistic(model, X));
  });
});

describe('probabilitiesLogistic', () => {
  it('gives one probability per class, adding up to 1', () => {
    for (const p of probabilitiesLogistic(model, X.slice(0, 10))) {
      expect(p).toHaveLength(3);
      expect(p.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 10);
    }
  });

  it('stays finite for very large inputs', () => {
    const [p] = probabilitiesLogistic(model, [[1e6, 1e6]]);
    expect(p.every(Number.isFinite)).toBe(true);
  });
});
