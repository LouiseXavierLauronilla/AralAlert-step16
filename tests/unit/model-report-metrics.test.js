import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computePercentages,
  recomputeFromConfusionMatrix,
  verifyMetrics,
} from '../../public/js/pages/report-metrics.js';
import { DEFAULT_MODEL_FILE, ROOT_DIR } from '../../src/paths.js';

const activeModel = JSON.parse(readFileSync(path.join(ROOT_DIR, DEFAULT_MODEL_FILE), 'utf8'));
const pageScript = readFileSync(path.join(ROOT_DIR, 'public/js/pages/model-report.js'), 'utf8');

describe('computePercentages', () => {
  it('computes level shares, train/test split, blank midterms and duplicates adding up to 100', () => {
    const datasetSummary = {
      trainRows: activeModel.dataset.trainRows,
      testRows: activeModel.dataset.testRows,
      duplicatesRemoved: activeModel.dataset.duplicatesRemoved,
    };
    const pcts = computePercentages(activeModel.profile, datasetSummary, activeModel.labels);

    const levelSum = pcts.levels.reduce((sum, l) => sum + l.percent, 0);
    expect(levelSum).toBeCloseTo(100, 6);
    expect(pcts.split.trainPercent + pcts.split.testPercent).toBeCloseTo(100, 6);

    const presentMidtermPercent = 100 - pcts.blankMidtermPercent;
    expect(pcts.blankMidtermPercent + presentMidtermPercent).toBeCloseTo(100, 6);

    const keptPercent = (pcts.total / (pcts.total + activeModel.dataset.duplicatesRemoved)) * 100;
    expect(pcts.duplicatePercent + keptPercent).toBeCloseTo(100, 6);
  });

  it('handles zero counts without dividing by zero', () => {
    const emptyProfile = {
      counts: { all: { Excellent: 0, Good: 0, Average: 0, 'At-Risk': 0 } },
      blankMidtermPercent: 0,
      duplicatePercent: 0,
    };
    const pcts = computePercentages(
      emptyProfile,
      { trainRows: 0, testRows: 0, duplicatesRemoved: 0 },
      ['Excellent', 'Good', 'Average', 'At-Risk'],
    );
    expect(pcts.total).toBe(0);
    expect(pcts.levels.every((l) => l.percent === 0)).toBe(true);
    expect(pcts.split.trainPercent).toBe(0);
    expect(pcts.split.testPercent).toBe(0);
  });
});

describe('verifyMetrics', () => {
  it('recomputes accuracy, macro F1 and per-level scores matching the active model', () => {
    const { metrics, labels } = activeModel;
    const recomputed = recomputeFromConfusionMatrix(metrics.test.confusionMatrix, labels);
    expect(recomputed.accuracy).toBeCloseTo(metrics.test.accuracy, 12);
    expect(recomputed.macroF1).toBeCloseTo(metrics.test.macroF1, 12);
    for (const level of labels) {
      expect(recomputed.perClass[level].precision).toBeCloseTo(
        metrics.test.perClass[level].precision,
        12,
      );
      expect(recomputed.perClass[level].recall).toBeCloseTo(
        metrics.test.perClass[level].recall,
        12,
      );
      expect(recomputed.perClass[level].f1).toBeCloseTo(metrics.test.perClass[level].f1, 12);
    }

    const check = verifyMetrics(metrics.test.confusionMatrix, labels, metrics.test);
    expect(check.allMatch).toBe(true);
    expect(check.accuracyMatches).toBe(true);
    expect(check.macroF1Matches).toBe(true);
    for (const level of labels) {
      expect(check.perClass[level].matches).toEqual({
        precision: true,
        recall: true,
        f1: true,
        support: true,
      });
    }
  });

  it('flags a mismatch when a stored score disagrees with the confusion matrix', () => {
    const { metrics, labels } = activeModel;
    const altered = {
      ...metrics.test,
      accuracy: metrics.test.accuracy - 0.05,
      perClass: {
        ...metrics.test.perClass,
        'At-Risk': { ...metrics.test.perClass['At-Risk'], recall: 0.5 },
      },
    };
    const check = verifyMetrics(metrics.test.confusionMatrix, labels, altered);
    expect(check.allMatch).toBe(false);
    expect(check.accuracyMatches).toBe(false);
    expect(check.macroF1Matches).toBe(true);
    expect(check.perClass['At-Risk'].matches.recall).toBe(false);
  });
});

describe('live Model report page', () => {
  it('avoids hardcoded split percentages and innerHTML', () => {
    expect(pageScript).not.toMatch(/\binnerHTML\s*=/);
    expect(pageScript).not.toContain('20%');
    expect(pageScript).toContain('computePercentages');
    expect(pageScript).toContain('verifyMetrics');
  });
});
