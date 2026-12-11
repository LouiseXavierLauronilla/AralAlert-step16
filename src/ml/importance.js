// Permutation feature importance: shuffle one feature's column so it no longer
// matches its rows, and measure how much macro F1 drops. A big drop means the
// model relies on that feature. Repeated a few times and averaged.

import { macroF1 } from './metrics.js';
import { shuffle } from './random.js';

export function permutationImportance({ predict, X, y, nClasses, rng, repeats = 5 }) {
  const baseline = macroF1(y, predict(X), nClasses);
  const nFeatures = X[0].length;

  return Array.from({ length: nFeatures }, (_, j) => {
    const drops = [];
    for (let r = 0; r < repeats; r++) {
      const permuted = shuffle(
        X.map((row) => row[j]),
        rng,
      );
      const XPermuted = X.map((row, i) => row.map((v, col) => (col === j ? permuted[i] : v)));
      drops.push(baseline - macroF1(y, predict(XPermuted), nClasses));
    }
    const importance = drops.reduce((s, d) => s + d, 0) / repeats;
    const std = Math.sqrt(drops.reduce((s, d) => s + (d - importance) ** 2, 0) / repeats);
    return { feature: j, importance, std };
  });
}
