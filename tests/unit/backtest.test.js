import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBacktestCsv } from '../../src/import/backtest-csv.js';
import { RISK_LEVELS } from '../../src/ml/config.js';
import { loadModel } from '../../src/ml/predictor.js';
import { DEFAULT_MODEL_FILE, ROOT_DIR } from '../../src/paths.js';
import { runBacktest } from '../../src/services/backtest.js';
import { verifyMetrics } from '../../public/js/pages/report-metrics.js';
import { generatePastClass, toPastClassCsv } from '../../scripts/generate-past-class.js';

// A model that says whatever level the test puts in the quiz average (1 = Excellent ... 4 = At-Risk),
// so the expected scores below can be worked out by hand.
const fakeModel = {
  version: 9,
  bundle: {
    metrics: {
      test: { accuracy: 0.9, macroF1: 0.85, perClass: { 'At-Risk': { recall: 0.88 } } },
    },
  },
  predict: (record) => ({ riskLevel: RISK_LEVELS[record.quiz_avg - 1] }),
};
const student = (said, finalGrade, midterm = 2) => ({
  record: { quiz_avg: said, midterm_grade: midterm },
  finalGrade,
});

describe('runBacktest', () => {
  // Real levels from the grades: 1.25 Excellent, 2.0 Good, 2.75 Average, 4.0 At-Risk.
  const rows = [
    student(1, 1.25), // right
    student(1, 2.0), // said Excellent, really Good
    student(2, 2.0), // right
    student(3, 2.75), // right
    student(3, 4.0, null), // said Average, really At-Risk (a miss)
    student(4, 4.0), // right
    student(4, 5.0), // right
  ];
  const result = runBacktest(fakeModel, rows);

  it('builds the confusion matrix from what the model said and what really happened', () => {
    expect(result.confusionMatrix).toEqual([
      [1, 0, 0, 0],
      [1, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 1, 2],
    ]);
    expect(result.labels).toEqual(RISK_LEVELS);
    expect(result.rows).toBe(7);
    expect(result.modelVersion).toBe(9);
  });

  it('works out accuracy, macro F1 and per-level scores', () => {
    expect(result.accuracy).toBeCloseTo(5 / 7, 10);
    // F1: Excellent 2*0.5*1/1.5 = 2/3, Good 2*1*0.5/1.5 = 2/3, Average 2*0.5*1/1.5 = 2/3, At-Risk 2*1*(2/3)/(5/3) = 0.8
    expect(result.macroF1).toBeCloseTo((2 / 3 + 2 / 3 + 2 / 3 + 0.8) / 4, 10);
    expect(result.perClass['At-Risk']).toMatchObject({ precision: 1, support: 3 });
    expect(result.perClass['At-Risk'].recall).toBeCloseTo(2 / 3, 10);
    expect(result.perClass.Good).toMatchObject({ precision: 1, recall: 0.5, support: 2 });
  });

  it('reports how many At-Risk students were caught', () => {
    expect(result.atRisk.total).toBe(3);
    expect(result.atRisk.caught).toBe(2);
    expect(result.atRisk.recall).toBeCloseTo(2 / 3, 10);
  });

  it("gives the score of always guessing the most common level, and the model's own test scores", () => {
    expect(result.majorityAccuracy).toBeCloseTo(3 / 7, 10); // At-Risk is the biggest group
    expect(result.modelTest).toEqual({ accuracy: 0.9, macroF1: 0.85, atRiskRecall: 0.88 });
  });

  it('counts blank midterms and warns about them and about a small class', () => {
    expect(result.blankMidterms).toBe(1);
    expect(result.warnings.join(' ')).toMatch(/Only 7 students/);
    expect(result.warnings.join(' ')).toMatch(
      /Only 3 students ended At-Risk, so each one moves At-Risk recall by 33 points/,
    );
    expect(result.warnings.join(' ')).toMatch(/1 student has no midterm grade/);
  });

  it('matches the recomputation the page does from the confusion matrix', () => {
    const check = verifyMetrics(result.confusionMatrix, result.labels, result);
    expect(check.allMatch).toBe(true);
  });

  it('says At-Risk recall cannot be calculated when nobody ended At-Risk, instead of showing 0%', () => {
    const none = runBacktest(fakeModel, [student(1, 1.25), student(2, 2.0)]);
    expect(none.atRisk).toEqual({ total: 0, caught: 0, recall: null });
    expect(none.warnings.join(' ')).toMatch(/No student in this file ended At-Risk/);
  });

  it('warns when a level has no students, because macro F1 averages all four levels', () => {
    const noExcellent = runBacktest(fakeModel, [
      student(2, 2.0),
      student(3, 2.75),
      student(4, 4.0),
    ]);
    expect(noExcellent.warnings.join(' ')).toMatch(/No student in this file ended Excellent/);
  });

  it('has no model test scores to compare with when the model file has none', () => {
    const bare = runBacktest({ ...fakeModel, bundle: {} }, [student(1, 1.25)]);
    expect(bare.modelTest).toBeNull();
  });

  it('turns a final grade into a level the way the training data does (1.60 counts as 1.50)', () => {
    const edge = runBacktest(fakeModel, [student(1, 1.6)]);
    expect(edge.perClass.Excellent.support).toBe(1);
  });
});

describe('a made-up past class with the real model', () => {
  const model = loadModel(
    JSON.parse(readFileSync(path.join(ROOT_DIR, DEFAULT_MODEL_FILE), 'utf8')),
  );
  const parsed = parseBacktestCsv(toPastClassCsv(generatePastClass({ rows: 200, seed: 31 })));
  const result = runBacktest(model, parsed.rows);

  it('is read without problems', () => {
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(200);
  });

  it("scores well above guessing and above the model's target on students it never saw", () => {
    expect(result.accuracy).toBeGreaterThan(result.majorityAccuracy + 0.2);
    expect(result.macroF1).toBeGreaterThan(0.75);
    expect(result.atRisk.recall).toBeGreaterThan(0.75);
  });

  it('keeps the demo file in the repo readable and scoring like the real thing', () => {
    const demo = parseBacktestCsv(
      readFileSync(path.join(ROOT_DIR, 'demo/past-class-backtest.csv'), 'utf8'),
    );
    expect(demo.errors).toEqual([]);
    expect(demo.rows).toHaveLength(120);
    expect(runBacktest(model, demo.rows).macroF1).toBeGreaterThan(0.75);
  });
});
