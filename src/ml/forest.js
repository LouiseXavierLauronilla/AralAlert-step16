// Random Forest: many decision trees that vote.
//
// Each tree learns from its own bootstrap sample (n rows drawn with
// replacement, so some rows repeat and others are left out) and looks at a
// random share of the features at every split. That makes the trees disagree in
// useful ways; their majority vote is steadier than any single tree. The share
// of trees voting for each risk level is the probability we show.

import { createRng } from './random.js';
import { buildTree, predictTree } from './tree.js';

export function trainForest(
  X,
  y,
  { nClasses, nEstimators = 100, maxFeatures = 0.5, maxDepth = 12, minSamplesLeaf = 1, seed = 42 },
) {
  const rng = createRng(seed);
  const n = X.length;
  const trees = [];
  for (let t = 0; t < nEstimators; t++) {
    const rows = Array.from({ length: n }, () => rng.int(n));
    trees.push(buildTree(X, y, { nClasses, maxDepth, minSamplesLeaf, maxFeatures, rng, rows }));
  }
  return { nClasses, trees };
}

// For each row, the share of trees voting for each class.
export function voteShares(forest, X) {
  return X.map((row) => {
    const votes = new Array(forest.nClasses).fill(0);
    for (const tree of forest.trees) votes[predictTree(tree, row)] += 1;
    return votes.map((v) => v / forest.trees.length);
  });
}

// The class with the most votes; a tie goes to the riskier (higher) class.
export function argmaxRiskier(shares) {
  let best = 0;
  for (let c = 1; c < shares.length; c++) {
    if (shares[c] >= shares[best]) best = c;
  }
  return best;
}

// At-Risk is the last (riskiest) class. A student is flagged At-Risk once that
// share of the trees vote At-Risk, even when another level has more votes;
// otherwise the most-voted level wins. With 0.5 this is a plain majority vote.
export function decideClass(shares, atRiskThreshold = 0.5) {
  const atRisk = shares.length - 1;
  return shares[atRisk] >= atRiskThreshold ? atRisk : argmaxRiskier(shares);
}

export function predictForest(forest, X, atRiskThreshold = 0.5) {
  return voteShares(forest, X).map((shares) => decideClass(shares, atRiskThreshold));
}
