// Pure calculations for the live Model report page: percentages from counts
// and score recomputation from the confusion matrix as a built-in self-check.

const safeDivide = (a, b) => (b === 0 ? 0 : a / b);

export function computePercentages(profile, dataset, labels = Object.keys(profile.counts.all)) {
  const counts = profile.counts.all;
  const total = labels.reduce((sum, level) => sum + (counts[level] ?? 0), 0);
  const levels = labels.map((level) => {
    const count = counts[level] ?? 0;
    return {
      level,
      count,
      percent: safeDivide(count, total) * 100,
    };
  });

  const trainRows = dataset.trainRows ?? 0;
  const testRows = dataset.testRows ?? 0;
  const splitTotal = trainRows + testRows;
  const split = {
    trainRows,
    testRows,
    trainPercent: safeDivide(trainRows, splitTotal) * 100,
    testPercent: safeDivide(testRows, splitTotal) * 100,
  };

  const blankMidterms = profile.blankMidterms ?? 0;
  const blankMidtermPercent =
    profile.blankMidterms !== undefined && total > 0
      ? (blankMidterms / total) * 100
      : (profile.blankMidtermPercent ?? 0);

  const duplicatesRemoved = dataset.duplicatesRemoved ?? 0;
  const rowsRead = total + duplicatesRemoved;
  const duplicatePercent =
    dataset.duplicatesRemoved !== undefined && rowsRead > 0
      ? (duplicatesRemoved / rowsRead) * 100
      : (profile.duplicatePercent ?? 0);

  return { levels, total, split, blankMidtermPercent, duplicatePercent };
}

export function recomputeFromConfusionMatrix(matrix, labels) {
  const nClasses = labels.length;
  let total = 0;
  let correct = 0;
  for (let i = 0; i < matrix.length; i++) {
    for (let j = 0; j < matrix[i].length; j++) {
      total += matrix[i][j];
      if (i === j) correct += matrix[i][j];
    }
  }

  const perClassList = matrix.map((row, c) => {
    const truePositives = row[c];
    const predictedAsC = matrix.reduce((sum, r) => sum + r[c], 0);
    const support = row.reduce((sum, v) => sum + v, 0);
    const precision = safeDivide(truePositives, predictedAsC);
    const recall = safeDivide(truePositives, support);
    const f1 = safeDivide(2 * precision * recall, precision + recall);
    return { precision, recall, f1, support };
  });

  return {
    accuracy: safeDivide(correct, total),
    macroF1: nClasses > 0 ? perClassList.reduce((sum, c) => sum + c.f1, 0) / nClasses : 0,
    perClass: Object.fromEntries(labels.map((level, c) => [level, perClassList[c]])),
  };
}

export function verifyMetrics(confusionMatrix, labels, storedTest, tolerance = 1e-9) {
  const recomputed = recomputeFromConfusionMatrix(confusionMatrix, labels);
  const eq = (a, b) => Math.abs(a - b) <= tolerance;

  const perClass = Object.fromEntries(
    labels.map((level) => {
      const r = recomputed.perClass[level];
      const s = storedTest.perClass[level];
      return [
        level,
        {
          ...r,
          matches: {
            precision: eq(r.precision, s.precision),
            recall: eq(r.recall, s.recall),
            f1: eq(r.f1, s.f1),
            support: r.support === s.support,
          },
        },
      ];
    }),
  );

  const accuracyMatches = eq(recomputed.accuracy, storedTest.accuracy);
  const macroF1Matches = eq(recomputed.macroF1, storedTest.macroF1);
  const allMatch =
    accuracyMatches &&
    macroF1Matches &&
    labels.every((level) => {
      const m = perClass[level].matches;
      return m.precision && m.recall && m.f1 && m.support;
    });

  return {
    accuracy: recomputed.accuracy,
    accuracyMatches,
    macroF1: recomputed.macroF1,
    macroF1Matches,
    perClass,
    allMatch,
  };
}
