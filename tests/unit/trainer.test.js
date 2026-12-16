import { describe, expect, it } from 'vitest';
import { FEATURE_NAMES, RISK_LEVELS } from '../../src/ml/config.js';
import { expandGrid, trainModel } from '../../src/ml/trainer.js';
import { generateDataset } from '../../scripts/generate-dataset.js';
import { SUBJECT_PROFILE } from '../../src/ml/subject.js';

const rows = generateDataset({ rows: 240, seed: 3 });
const grid = { nEstimators: [5, 15], maxFeatures: [0.5], maxDepth: [3, 6] };
const options = { grid, folds: 3, seed: 1, version: 4, datasetName: 'test.csv' };
const bundle = trainModel(rows, { ...options, subject: SUBJECT_PROFILE });
const bundleWithoutSubject = trainModel(rows, options);

describe('expandGrid', () => {
  it('lists every combination of the settings', () => {
    expect(expandGrid(grid)).toEqual([
      { nEstimators: 5, maxFeatures: 0.5, maxDepth: 3 },
      { nEstimators: 5, maxFeatures: 0.5, maxDepth: 6 },
      { nEstimators: 15, maxFeatures: 0.5, maxDepth: 3 },
      { nEstimators: 15, maxFeatures: 0.5, maxDepth: 6 },
    ]);
  });
});

describe('trainModel', () => {
  it('labels the bundle with its format, version, features and risk levels', () => {
    expect(bundle).toMatchObject({
      format: 'aralalert-model',
      formatVersion: 1,
      version: 4,
      algorithm: 'RandomForest',
      features: FEATURE_NAMES,
      labels: RISK_LEVELS,
    });
  });

  it('records the subject the model was trained for', () => {
    expect(bundle.subject).toEqual(SUBJECT_PROFILE);
    expect(bundle.subject.code).toBe('CC 316');
    expect(bundle.subject.gradingParts.find((part) => part.key === 'termExam').weight).toBe(0.4);
  });

  it('leaves the subject empty when none is given', () => {
    expect(bundleWithoutSubject.subject).toBeNull();
  });

  it('removes duplicate rows and records the dataset size', () => {
    const removed = rows.length - new Set(rows.map((r) => JSON.stringify(r))).size;
    expect(bundle.dataset).toMatchObject({
      name: 'test.csv',
      rowsRead: rows.length,
      duplicatesRemoved: removed,
    });
    expect(bundle.dataset.trainRows + bundle.dataset.testRows).toBe(rows.length - removed);
  });

  it('scores every grid combination with cross-validation and keeps the best', () => {
    expect(bundle.gridSearch).toHaveLength(4);
    const best = Math.max(...bundle.gridSearch.map((g) => g.cvMacroF1));
    const winner = bundle.gridSearch.find((g) => g.cvMacroF1 === best);
    expect(bundle.params).toEqual(winner.params);
  });

  it('reports test scores for the forest and the baseline', () => {
    for (const result of [bundle.metrics.test, bundle.metrics.baseline.test]) {
      expect(result.macroF1).toBeGreaterThan(0.4);
      expect(Object.keys(result.perClass)).toEqual(RISK_LEVELS);
      const total = result.confusionMatrix.flat().reduce((s, v) => s + v, 0);
      expect(total).toBe(bundle.dataset.testRows);
    }
    expect(bundle.metrics.cv.folds).toHaveLength(3);
  });

  it('compares Random Forest, Decision Tree and Logistic Regression on the same split and folds', () => {
    const { comparison } = bundle.metrics;
    expect(comparison.map((c) => c.algorithm)).toEqual([
      'Random Forest',
      'Decision Tree',
      'Logistic Regression',
    ]);
    for (const entry of comparison) {
      expect(entry.cv.folds).toHaveLength(3);
      expect(entry.cv.macroF1).toBeGreaterThan(0.4);
      expect(entry.test.macroF1).toBeGreaterThan(0.4);
      expect(Object.keys(entry.test.perClass)).toEqual(RISK_LEVELS);
      const total = entry.test.confusionMatrix.flat().reduce((s, v) => s + v, 0);
      expect(total).toBe(bundle.dataset.testRows);
    }
    expect(comparison[0].cv).toEqual(bundle.metrics.cv);
    expect(comparison[0].test).toEqual(bundle.metrics.test);
    expect(comparison[2].cv).toEqual(bundle.metrics.baseline.cv);
    expect(comparison[2].test).toEqual(bundle.metrics.baseline.test);
  });

  it('ranks the eight features by permutation importance', () => {
    expect(bundle.featureImportance.map((f) => f.feature).sort()).toEqual(
      [...FEATURE_NAMES].sort(),
    );
    const values = bundle.featureImportance.map((f) => f.importance);
    expect(values).toEqual([...values].sort((a, b) => b - a));
  });

  it('stores the average Good student for explaining predictions later', () => {
    expect(Object.keys(bundle.referenceProfile)).toEqual(FEATURE_NAMES);
    expect(bundle.referenceProfile.attendance_rate).toBeGreaterThan(70);
  });

  it('builds a dataset profile whose counts add up to the rows and percentages add up to 100', () => {
    const { profile, dataset } = bundle;
    const sumCounts = (obj) => RISK_LEVELS.reduce((sum, level) => sum + obj[level], 0);
    const totalRows = dataset.trainRows + dataset.testRows;

    expect(sumCounts(profile.counts.train)).toBe(dataset.trainRows);
    expect(sumCounts(profile.counts.test)).toBe(dataset.testRows);
    expect(sumCounts(profile.counts.all)).toBe(totalRows);

    for (const level of RISK_LEVELS) {
      expect(profile.counts.train[level] + profile.counts.test[level]).toBe(
        profile.counts.all[level],
      );
    }

    const levelShareSum = RISK_LEVELS.reduce(
      (sum, level) => sum + (profile.counts.all[level] / totalRows) * 100,
      0,
    );
    expect(levelShareSum).toBeCloseTo(100, 6);

    const splitPercentSum =
      (dataset.trainRows / totalRows) * 100 + (dataset.testRows / totalRows) * 100;
    expect(splitPercentSum).toBeCloseTo(100, 6);

    const nonBlankMidtermPercent = ((totalRows - profile.blankMidterms) / totalRows) * 100;
    expect(profile.blankMidtermPercent + nonBlankMidtermPercent).toBeCloseTo(100, 1);
    expect(profile.blankMidtermPercent).toBeGreaterThan(0);

    const keptPercent = ((dataset.rowsRead - dataset.duplicatesRemoved) / dataset.rowsRead) * 100;
    expect(profile.duplicatePercent + keptPercent).toBeCloseTo(100, 1);
    expect(profile.duplicatePercent).toBeGreaterThan(0);
  });

  it('records raw min, max, average per level and the subject grading weights in profile', () => {
    const { profile } = bundle;
    expect(Object.keys(profile.featuresByLevel)).toEqual(RISK_LEVELS);
    for (const level of RISK_LEVELS) {
      expect(Object.keys(profile.featuresByLevel[level])).toEqual(FEATURE_NAMES);
      for (const name of FEATURE_NAMES) {
        const stat = profile.featuresByLevel[level][name];
        expect(stat.min).toBeLessThanOrEqual(stat.avg);
        expect(stat.avg).toBeLessThanOrEqual(stat.max);
      }
      expect(profile.featuresByLevel[level].attendance_rate.min).toBeGreaterThanOrEqual(0);
      expect(profile.featuresByLevel[level].attendance_rate.max).toBeLessThanOrEqual(100);
      expect(profile.featuresByLevel[level].prelim_grade.min).toBeGreaterThanOrEqual(1);
      expect(profile.featuresByLevel[level].prelim_grade.max).toBeLessThanOrEqual(5);
    }

    expect(profile.subject.code).toBe(SUBJECT_PROFILE.code);
    expect(profile.subject.name).toBe(SUBJECT_PROFILE.name);
    expect(profile.subject.gradingWeights).toEqual(SUBJECT_PROFILE.gradingParts);
    const weightPercentSum = profile.subject.gradingWeights.reduce(
      (sum, part) => sum + part.weight * 100,
      0,
    );
    expect(weightPercentSum).toBeCloseTo(100, 6);
    expect(bundleWithoutSubject.profile.subject.code).toBe(SUBJECT_PROFILE.code);
  });

  it('handles a risk level with all blank midterms in the profile without failing', () => {
    const noExcellentMidterms = rows.map((r) =>
      r.risk_level === 'Excellent' ? { ...r, midterm_grade: null } : r,
    );
    const partial = trainModel(noExcellentMidterms, {
      ...options,
      bestParams: { nEstimators: 5, maxFeatures: 0.5, maxDepth: 3 },
    });
    expect(partial.profile.featuresByLevel.Excellent.midterm_grade).toEqual({
      min: null,
      max: null,
      avg: null,
    });
  });

  it('checks the results against the quality targets', () => {
    expect(bundle.targets).toEqual({
      macroF1: {
        target: 0.8,
        value: bundle.metrics.test.macroF1,
        met: bundle.metrics.test.macroF1 >= 0.8,
      },
      atRiskRecall: {
        target: 0.85,
        value: bundle.metrics.test.perClass['At-Risk'].recall,
        met: bundle.metrics.test.perClass['At-Risk'].recall >= 0.85,
      },
      beatsBaseline: {
        value: bundle.metrics.test.macroF1 - bundle.metrics.baseline.test.macroF1,
        met: bundle.metrics.test.macroF1 > bundle.metrics.baseline.test.macroF1,
      },
    });
  });

  it('tunes the At-Risk threshold on cross-validation, never on the test set', () => {
    const { decision } = bundle;
    expect(decision.tuning.map((t) => t.threshold)).toEqual([0.5, 0.45, 0.4, 0.35, 0.3, 0.25]);
    const reaching = decision.tuning.find((t) => t.atRiskRecall >= 0.85);
    expect(decision.atRiskThreshold).toBe(reaching ? reaching.threshold : 0.25);
  });

  it('gives the same model for the same seed', () => {
    const again = trainModel(rows, options);
    expect(again.forest).toEqual(bundle.forest);
    expect(again.metrics).toEqual(bundle.metrics);
  });

  it('skips the grid search when given the best settings from an earlier run', () => {
    const params = { nEstimators: 5, maxFeatures: 0.5, maxDepth: 3 };
    const quick = trainModel(rows, { ...options, bestParams: params });
    expect(quick.gridSearch).toEqual([]);
    expect(quick.params).toEqual(params);
  });

  it('can be saved as JSON', () => {
    expect(JSON.parse(JSON.stringify(bundle))).toEqual(bundle);
  });
});
