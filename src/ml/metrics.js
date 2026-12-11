// Scores and data splits for the model report. Classes are numbers 0..k-1
// (the index into RISK_LEVELS).

import { shuffle } from './random.js';

export function accuracy(yTrue, yPred) {
  const correct = yTrue.filter((y, i) => y === yPred[i]).length;
  return correct / yTrue.length;
}

// matrix[true class][predicted class] = count
export function confusionMatrix(yTrue, yPred, nClasses) {
  const matrix = Array.from({ length: nClasses }, () => Array(nClasses).fill(0));
  yTrue.forEach((y, i) => {
    matrix[y][yPred[i]] += 1;
  });
  return matrix;
}

const safeDivide = (a, b) => (b === 0 ? 0 : a / b);

export function classReport(yTrue, yPred, nClasses) {
  const matrix = confusionMatrix(yTrue, yPred, nClasses);
  return matrix.map((row, c) => {
    const truePositives = row[c];
    const predictedAsC = matrix.reduce((s, r) => s + r[c], 0);
    const support = row.reduce((s, v) => s + v, 0);
    const precision = safeDivide(truePositives, predictedAsC);
    const recall = safeDivide(truePositives, support);
    const f1 = safeDivide(2 * precision * recall, precision + recall);
    return { precision, recall, f1, support };
  });
}

// Every class counts the same, so a weak At-Risk score pulls the total down.
export function macroF1(yTrue, yPred, nClasses) {
  const report = classReport(yTrue, yPred, nClasses);
  return report.reduce((s, c) => s + c.f1, 0) / nClasses;
}

function indexesByClass(y) {
  const groups = new Map();
  y.forEach((label, i) => {
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(i);
  });
  return [...groups.keys()].sort((a, b) => a - b).map((label) => groups.get(label));
}

const ascending = (a, b) => a - b;

// Splits row indexes into train and test, keeping each class's share the same.
export function stratifiedSplit(y, testRatio, rng) {
  const trainIdx = [];
  const testIdx = [];
  for (const group of indexesByClass(y)) {
    const order = shuffle(group, rng);
    const nTest = Math.round(order.length * testRatio);
    testIdx.push(...order.slice(0, nTest));
    trainIdx.push(...order.slice(nTest));
  }
  return { trainIdx: trainIdx.sort(ascending), testIdx: testIdx.sort(ascending) };
}

// k folds; each row is in the test part of exactly one fold, and every fold
// keeps the class mix of the whole set.
export function stratifiedKFold(y, k, rng) {
  const foldOf = new Array(y.length);
  for (const group of indexesByClass(y)) {
    shuffle(group, rng).forEach((rowIndex, position) => {
      foldOf[rowIndex] = position % k;
    });
  }
  return Array.from({ length: k }, (_, fold) => {
    const trainIdx = [];
    const testIdx = [];
    foldOf.forEach((f, i) => (f === fold ? testIdx : trainIdx).push(i));
    return { trainIdx, testIdx };
  });
}
