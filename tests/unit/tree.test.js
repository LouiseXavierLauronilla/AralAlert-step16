import { describe, expect, it } from 'vitest';
import { buildTree, gini, predictTree, treeDepth } from '../../src/ml/tree.js';
import { createRng } from '../../src/ml/random.js';

const allFeatures = { rng: createRng(1), maxFeatures: 1 };

describe('gini', () => {
  it('is 0 for a pure group and 0.5 for an even two-class split', () => {
    expect(gini([10, 0], 10)).toBe(0);
    expect(gini([5, 5], 10)).toBe(0.5);
  });

  it('is 0 for an empty group', () => {
    expect(gini([0, 0], 0)).toBe(0);
  });
});

describe('buildTree', () => {
  it('splits halfway between the two groups on a one-feature problem', () => {
    const X = [[1], [2], [3], [10], [11], [12]];
    const y = [0, 0, 0, 1, 1, 1];
    const tree = buildTree(X, y, { nClasses: 2, maxDepth: 5, ...allFeatures });
    expect(tree.f).toBe(0);
    expect(tree.t).toBe(6.5);
    expect(predictTree(tree, [2.5])).toBe(0);
    expect(predictTree(tree, [9])).toBe(1);
  });

  it('makes a leaf right away when every row has the same class', () => {
    const tree = buildTree([[1], [2]], [1, 1], { nClasses: 2, maxDepth: 5, ...allFeatures });
    expect(tree).toEqual({ v: 1 });
  });

  it('needs two levels to learn an XOR pattern and gets every point right', () => {
    const X = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ];
    const y = [0, 1, 1, 0];
    const tree = buildTree(X, y, { nClasses: 2, maxDepth: 2, ...allFeatures });
    expect(X.map((row) => predictTree(tree, row))).toEqual(y);
  });

  it('never grows deeper than maxDepth', () => {
    const rng = createRng(3);
    const X = Array.from({ length: 300 }, () => [rng.next(), rng.next(), rng.next()]);
    const y = X.map(() => rng.int(4));
    const tree = buildTree(X, y, { nClasses: 4, maxDepth: 3, ...allFeatures });
    expect(treeDepth(tree)).toBeLessThanOrEqual(3);
  });

  it('keeps at least minSamplesLeaf rows on each side of a split', () => {
    const X = [[1], [2], [3], [4], [5], [6]];
    const y = [0, 1, 1, 1, 1, 1];
    const tree = buildTree(X, y, { nClasses: 2, maxDepth: 5, minSamplesLeaf: 2, ...allFeatures });
    // The only clean cut leaves one row on the left, which is not allowed.
    expect(predictTree(tree, [1])).toBe(1);
  });

  it('breaks a tie in a leaf toward the riskier class', () => {
    const tree = buildTree([[1], [1]], [0, 3], { nClasses: 4, maxDepth: 5, ...allFeatures });
    expect(tree).toEqual({ v: 3 });
  });

  it('only uses the rows it is given', () => {
    const X = [[1], [2], [100], [101]];
    const y = [0, 0, 1, 1];
    const tree = buildTree(X, y, { nClasses: 2, maxDepth: 5, rows: [0, 1], ...allFeatures });
    expect(tree).toEqual({ v: 0 });
  });

  it('looks at only a share of the features at each split when maxFeatures is below 1', () => {
    // Feature 1 separates the classes perfectly; feature 0 is noise. With half the
    // features per split, some seeds must start with feature 0.
    const rng = createRng(8);
    const X = Array.from({ length: 40 }, (_, i) => [rng.next(), i < 20 ? 0 : 1]);
    const y = X.map((row) => row[1]);
    const roots = new Set();
    for (let seed = 0; seed < 20; seed++) {
      const tree = buildTree(X, y, {
        nClasses: 2,
        maxDepth: 1,
        maxFeatures: 0.5,
        rng: createRng(seed),
      });
      roots.add(tree.f);
    }
    expect(roots).toEqual(new Set([0, 1]));
  });
});
