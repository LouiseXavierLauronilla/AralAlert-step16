// The training pipeline, shared by `npm run train` and (in Phase 5) the admin
// Retrain button.
//
//  1. Remove duplicate rows
//  2. Split 80% train / 20% test, keeping the class mix (stratified)
//  3. Stratified k-fold cross-validation on the train part for every grid
//     setting of the Random Forest, and for the Logistic Regression baseline.
//     Cleaning (median fill, IQR caps, scaling) is learned inside each fold, so
//     no fold ever sees its own test rows.
//  4. Keep the setting with the best mean macro F1
//  5. Train the final forest and baseline on the whole train part
//  6. Score both on the untouched 20% test part, then measure permutation
//     feature importance on it
//
// The model that ships is the one these test scores describe.

import { FEATURE_NAMES, LABEL_COLUMN, RISK_BANDS, RISK_LEVELS } from './config.js';
import { decideClass, predictForest, trainForest, voteShares } from './forest.js';
import { permutationImportance } from './importance.js';
import { probabilitiesLogistic, trainLogistic } from './logistic.js';
import {
  accuracy,
  classReport,
  confusionMatrix,
  macroF1,
  stratifiedKFold,
  stratifiedSplit,
} from './metrics.js';
import { fitPreprocessor, removeDuplicates, rowsToMatrix, transform } from './preprocessing.js';
import { createRng } from './random.js';
import { SUBJECT_PROFILE } from './subject.js';
import { buildTree, predictTree } from './tree.js';

export const DEFAULT_GRID = {
  nEstimators: [50, 100, 200],
  maxFeatures: [0.5, 0.8],
  maxDepth: [8, 12],
};

export const TARGETS = { macroF1: 0.8, atRiskRecall: 0.85 };

// Candidate At-Risk thresholds, from a plain majority vote down to 25% of votes.
export const AT_RISK_THRESHOLDS = [0.5, 0.45, 0.4, 0.35, 0.3, 0.25];

const N_CLASSES = RISK_LEVELS.length;
const AT_RISK = RISK_LEVELS.indexOf('At-Risk');
const TEST_SHARE = 0.2;

const pick = (items, idx) => idx.map((i) => items[i]);
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const std = (xs) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

export function expandGrid(grid) {
  const combos = [];
  for (const nEstimators of grid.nEstimators) {
    for (const maxFeatures of grid.maxFeatures) {
      for (const maxDepth of grid.maxDepth) combos.push({ nEstimators, maxFeatures, maxDepth });
    }
  }
  return combos;
}

export function evaluate(yTrue, yPred) {
  const report = classReport(yTrue, yPred, N_CLASSES);
  return {
    accuracy: accuracy(yTrue, yPred),
    macroF1: macroF1(yTrue, yPred, N_CLASSES),
    perClass: Object.fromEntries(RISK_LEVELS.map((level, c) => [level, report[c]])),
    confusionMatrix: confusionMatrix(yTrue, yPred, N_CLASSES),
  };
}

function prepareFolds(X, y, folds, rng) {
  return stratifiedKFold(y, folds, rng).map(({ trainIdx, testIdx }) => {
    const params = fitPreprocessor(pick(X, trainIdx));
    return {
      Xfit: transform(pick(X, trainIdx), params),
      yfit: pick(y, trainIdx),
      Xcheck: transform(pick(X, testIdx), params),
      ycheck: pick(y, testIdx),
    };
  });
}

const forestOptions = (params, seed) => ({ nClasses: N_CLASSES, ...params, seed });

// Trains on each fold's fit part and returns the class shares for its check part.
function outOfFold(folds, fitShares) {
  return folds.map((f) => ({ shares: fitShares(f.Xfit, f.yfit, f.Xcheck), y: f.ycheck }));
}

function cvScore(oof, threshold = 0.5) {
  const scores = oof.map(({ shares, y }) =>
    macroF1(
      y,
      shares.map((s) => decideClass(s, threshold)),
      N_CLASSES,
    ),
  );
  return { macroF1: mean(scores), std: std(scores), folds: scores };
}

// Picks the highest threshold whose out-of-fold At-Risk recall reaches the
// target, so we accept as few false alarms as the target allows. If none
// reaches it, the lowest threshold is used.
function tuneThreshold(oof) {
  const y = oof.flatMap((o) => o.y);
  const shares = oof.flatMap((o) => o.shares);
  const tuning = AT_RISK_THRESHOLDS.map((threshold) => {
    const pred = shares.map((s) => decideClass(s, threshold));
    return {
      threshold,
      atRiskRecall: classReport(y, pred, N_CLASSES)[AT_RISK].recall,
      macroF1: macroF1(y, pred, N_CLASSES),
    };
  });
  const chosen = tuning.find((t) => t.atRiskRecall >= TARGETS.atRiskRecall) ?? tuning.at(-1);
  return { atRiskThreshold: chosen.threshold, tuning };
}

// Wraps a single tree's prediction as a 1-vs-0 vote share vector so it can
// use the same CV, threshold tuning and evaluation helpers as the other models.
function treeShares(tree, X) {
  return X.map((row) => {
    const shares = new Array(N_CLASSES).fill(0);
    shares[predictTree(tree, row)] = 1;
    return shares;
  });
}

function scoreComparator(preparedFolds, Xtrain, ytrain, Xtest, ytest, fitShares) {
  const oof = outOfFold(preparedFolds, fitShares);
  const decision = tuneThreshold(oof);
  const test = evaluate(
    ytest,
    fitShares(Xtrain, ytrain, Xtest).map((s) => decideClass(s, decision.atRiskThreshold)),
  );
  return { cv: cvScore(oof), decision, test };
}

function buildProfile({ inputRows, rows, removed, X, y, trainIdx, testIdx, subject }) {
  const countsFor = (indices) => {
    const counts = Object.fromEntries(RISK_LEVELS.map((level) => [level, 0]));
    for (const i of indices) counts[RISK_LEVELS[y[i]]] += 1;
    return counts;
  };
  const allIdx = rows.map((_, i) => i);
  const midtermIdx = FEATURE_NAMES.indexOf('midterm_grade');
  const blankMidterms = X.filter((r) => r[midtermIdx] === null).length;
  const pctOf = (part, total) => (total > 0 ? Number(((part / total) * 100).toFixed(2)) : 0);

  const featuresByLevel = Object.fromEntries(
    RISK_LEVELS.map((level, c) => {
      const levelRows = X.filter((_, i) => y[i] === c);
      const stats = Object.fromEntries(
        FEATURE_NAMES.map((name, j) => {
          const vals = levelRows.map((r) => r[j]).filter((v) => v !== null);
          if (vals.length === 0) return [name, { min: null, max: null, avg: null }];
          let min = Infinity;
          let max = -Infinity;
          let sum = 0;
          for (const v of vals) {
            if (v < min) min = v;
            if (v > max) max = v;
            sum += v;
          }
          return [name, { min, max, avg: Number((sum / vals.length).toFixed(2)) }];
        }),
      );
      return [level, stats];
    }),
  );

  const subjectInfo = subject ?? SUBJECT_PROFILE;
  return {
    counts: {
      train: countsFor(trainIdx),
      test: countsFor(testIdx),
      all: countsFor(allIdx),
    },
    blankMidterms,
    blankMidtermPercent: pctOf(blankMidterms, rows.length),
    duplicatePercent: pctOf(removed, inputRows.length),
    featuresByLevel,
    subject: {
      code: subjectInfo.code,
      name: subjectInfo.name,
      gradingWeights: subjectInfo.gradingParts.map(({ key, label, weight }) => ({
        key,
        label,
        weight,
      })),
    },
  };
}

// Highest mean macro F1 wins; on a tie, the smaller and faster forest.
function bestOf(scored) {
  return [...scored].sort(
    (a, b) =>
      b.cv.macroF1 - a.cv.macroF1 ||
      a.params.nEstimators - b.params.nEstimators ||
      a.params.maxDepth - b.params.maxDepth,
  )[0];
}

export function trainModel(
  inputRows,
  {
    version = 1,
    seed = 2026,
    grid = DEFAULT_GRID,
    folds = 5,
    bestParams = null,
    datasetName = 'unknown',
    datasetChecksum = null,
    subject = null,
    onProgress = () => {},
  } = {},
) {
  const rng = createRng(seed);
  const { rows, removed } = removeDuplicates(inputRows, [...FEATURE_NAMES, LABEL_COLUMN]);
  const X = rowsToMatrix(rows, FEATURE_NAMES);
  const y = rows.map((r) => RISK_LEVELS.indexOf(r[LABEL_COLUMN]));
  if (y.includes(-1)) throw new Error('Every row needs a valid risk_level before training.');

  const { trainIdx, testIdx } = stratifiedSplit(y, TEST_SHARE, rng);
  const profile = buildProfile({ inputRows, rows, removed, X, y, trainIdx, testIdx, subject });
  const Xtrain = pick(X, trainIdx);
  const ytrain = pick(y, trainIdx);
  const Xtest = pick(X, testIdx);
  const ytest = pick(y, testIdx);

  const preparedFolds = prepareFolds(Xtrain, ytrain, folds, rng);
  const candidates = bestParams ? [bestParams] : expandGrid(grid);
  const scored = candidates.map((params, k) => {
    onProgress({ step: 'cross-validation', current: k + 1, total: candidates.length, params });
    const oof = outOfFold(preparedFolds, (Xa, ya, Xb) =>
      voteShares(trainForest(Xa, ya, forestOptions(params, seed)), Xb),
    );
    return { params, oof, cv: cvScore(oof) };
  });
  const best = bestOf(scored);
  const decision = tuneThreshold(best.oof);

  onProgress({ step: 'final model' });
  const preprocess = fitPreprocessor(Xtrain);
  const XtrainReady = transform(Xtrain, preprocess);
  const XtestReady = transform(Xtest, preprocess);
  const forest = trainForest(XtrainReady, ytrain, forestOptions(best.params, seed));
  const predict = (Xs) => predictForest(forest, Xs, decision.atRiskThreshold);
  const test = evaluate(ytest, predict(XtestReady));

  // Separate RNG so the Decision Tree never shifts the shared RNG used for
  // permutation feature importance on the Random Forest.
  const treeOpts = {
    nClasses: N_CLASSES,
    maxDepth: best.params.maxDepth,
    maxFeatures: 1,
    rng: createRng(seed + 1),
  };
  const tree = scoreComparator(
    preparedFolds,
    XtrainReady,
    ytrain,
    XtestReady,
    ytest,
    (Xa, ya, Xb) => treeShares(buildTree(Xa, ya, treeOpts), Xb),
  );
  const baseline = scoreComparator(
    preparedFolds,
    XtrainReady,
    ytrain,
    XtestReady,
    ytest,
    (Xa, ya, Xb) => probabilitiesLogistic(trainLogistic(Xa, ya, { nClasses: N_CLASSES }), Xb),
  );

  onProgress({ step: 'feature importance' });
  const featureImportance = permutationImportance({
    predict,
    X: XtestReady,
    y: ytest,
    nClasses: N_CLASSES,
    rng,
  })
    .map((r) => ({ feature: FEATURE_NAMES[r.feature], importance: r.importance, std: r.std }))
    .sort((a, b) => b.importance - a.importance);

  // The average Good student (raw units, blanks filled with medians), used to
  // explain how far a student is from doing well.
  const goodClass = RISK_LEVELS.indexOf('Good');
  const goodRows = Xtrain.filter((_, i) => ytrain[i] === goodClass);
  const referenceProfile = Object.fromEntries(
    FEATURE_NAMES.map((name, j) => [
      name,
      Number(mean(goodRows.map((r) => r[j] ?? preprocess.medians[j])).toFixed(2)),
    ]),
  );

  const atRiskRecall = test.perClass['At-Risk'].recall;
  return {
    format: 'aralalert-model',
    formatVersion: 1,
    version,
    algorithm: 'RandomForest',
    trainedAt: new Date().toISOString(),
    seed,
    features: FEATURE_NAMES,
    labels: RISK_LEVELS,
    bands: RISK_BANDS,
    subject,
    profile,
    params: best.params,
    decision,
    dataset: {
      name: datasetName,
      checksum: datasetChecksum,
      rowsRead: inputRows.length,
      duplicatesRemoved: removed,
      trainRows: trainIdx.length,
      testRows: testIdx.length,
    },
    metrics: {
      test,
      cv: best.cv,
      baseline: {
        algorithm: 'LogisticRegression',
        test: baseline.test,
        cv: baseline.cv,
        decision: baseline.decision,
      },
      comparison: [
        { algorithm: 'Random Forest', cv: best.cv, test },
        { algorithm: 'Decision Tree', cv: tree.cv, test: tree.test },
        { algorithm: 'Logistic Regression', cv: baseline.cv, test: baseline.test },
      ],
    },
    targets: {
      macroF1: {
        target: TARGETS.macroF1,
        value: test.macroF1,
        met: test.macroF1 >= TARGETS.macroF1,
      },
      atRiskRecall: {
        target: TARGETS.atRiskRecall,
        value: atRiskRecall,
        met: atRiskRecall >= TARGETS.atRiskRecall,
      },
      beatsBaseline: {
        value: test.macroF1 - baseline.test.macroF1,
        met: test.macroF1 > baseline.test.macroF1,
      },
    },
    gridSearch: bestParams
      ? []
      : scored.map((s) => ({ params: s.params, cvMacroF1: s.cv.macroF1, cvStd: s.cv.std })),
    featureImportance,
    referenceProfile,
    preprocess,
    forest,
  };
}
