// A CART decision tree for classification, written for AralAlert.
//
// Starting with all rows at the root, the tree tries every cut point
// ("feature <= threshold") on a random share of the features, keeps the cut
// that lowers Gini impurity the most, and repeats on each side until a group is
// pure, too small, or maxDepth is reached. A leaf predicts its most common class.
//
// Each feature's rows are sorted once per node and scanned left to right with
// running class counts, so finding a split costs O(n log n), not O(n²).
//
// Saved shape: a split node is { f: featureIndex, t: threshold, l: left, r: right },
// a leaf is { v: classIndex }.

import { shuffle } from './random.js';

// Gini impurity of a group: the chance that two rows drawn at random have
// different classes. 0 means every row has the same class.
export function gini(counts, n) {
  if (n === 0) return 0;
  let sumOfSquares = 0;
  for (const c of counts) sumOfSquares += (c / n) ** 2;
  return 1 - sumOfSquares;
}

// Most common class. On a tie the riskier (higher) class wins, because missing
// a struggling student is the worse mistake.
function majorityClass(counts) {
  let best = 0;
  for (let c = 1; c < counts.length; c++) {
    if (counts[c] >= counts[best]) best = c;
  }
  return best;
}

export function buildTree(
  X,
  y,
  { nClasses, maxDepth, minSamplesLeaf = 1, maxFeatures = 1, rng, rows = null },
) {
  const nFeatures = X[0].length;
  const allFeatures = Array.from({ length: nFeatures }, (_, j) => j);
  const featuresPerSplit = Math.max(1, Math.floor(maxFeatures * nFeatures));

  function classCounts(idx) {
    const counts = new Array(nClasses).fill(0);
    for (const i of idx) counts[y[i]] += 1;
    return counts;
  }

  function featuresToTry() {
    if (featuresPerSplit >= nFeatures) return allFeatures;
    return shuffle(allFeatures, rng).slice(0, featuresPerSplit);
  }

  function bestSplit(idx, counts) {
    const n = idx.length;
    let best = null;
    let bestImpurity = Infinity;

    for (const f of featuresToTry()) {
      const sorted = [...idx].sort((a, b) => X[a][f] - X[b][f]);
      const left = new Array(nClasses).fill(0);
      const right = [...counts];

      for (let k = 0; k < n - 1; k++) {
        const label = y[sorted[k]];
        left[label] += 1;
        right[label] -= 1;

        const x = X[sorted[k]][f];
        const xNext = X[sorted[k + 1]][f];
        const nLeft = k + 1;
        const nRight = n - nLeft;
        if (x === xNext || nLeft < minSamplesLeaf || nRight < minSamplesLeaf) continue;

        const impurity = (nLeft * gini(left, nLeft) + nRight * gini(right, nRight)) / n;
        if (impurity < bestImpurity) {
          bestImpurity = impurity;
          best = { f, t: (x + xNext) / 2 };
        }
      }
    }
    return best;
  }

  function grow(idx, depth) {
    const counts = classCounts(idx);
    const n = idx.length;
    const isPure = counts.some((c) => c === n);
    if (isPure || depth >= maxDepth || n < 2 * minSamplesLeaf) {
      return { v: majorityClass(counts) };
    }

    const split = bestSplit(idx, counts);
    if (!split) return { v: majorityClass(counts) };

    const leftRows = [];
    const rightRows = [];
    for (const i of idx) (X[i][split.f] <= split.t ? leftRows : rightRows).push(i);

    return { f: split.f, t: split.t, l: grow(leftRows, depth + 1), r: grow(rightRows, depth + 1) };
  }

  return grow(rows ?? X.map((_, i) => i), 0);
}

export function predictTree(tree, row) {
  let node = tree;
  while (node.v === undefined) node = row[node.f] <= node.t ? node.l : node.r;
  return node.v;
}

export function treeDepth(node) {
  if (node.v !== undefined) return 0;
  return 1 + Math.max(treeDepth(node.l), treeDepth(node.r));
}
