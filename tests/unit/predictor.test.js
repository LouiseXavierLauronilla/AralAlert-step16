import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RISK_LEVELS } from '../../src/ml/config.js';
import { loadModel, loadModelFromFile } from '../../src/ml/predictor.js';
import { trainModel } from '../../src/ml/trainer.js';
import { generateDataset } from '../../scripts/generate-dataset.js';

const bundle = trainModel(generateDataset({ rows: 400, seed: 8 }), {
  grid: { nEstimators: [30], maxFeatures: [0.5], maxDepth: [8] },
  folds: 2,
  version: 3,
});
const model = loadModel(bundle);

const strong = {
  attendance_rate: 99,
  study_hours_week: 18,
  prelim_grade: 1.25,
  midterm_grade: 1.25,
  quiz_avg: 96,
  activity_avg: 98,
  prev_gwa: 1.3,
  participation: 10,
};
const weak = {
  attendance_rate: 62,
  study_hours_week: 3,
  prelim_grade: 4.2,
  midterm_grade: 4.4,
  quiz_avg: 55,
  activity_avg: 60,
  prev_gwa: 3.6,
  participation: 3,
};

describe('loadModel', () => {
  it('exposes the model version', () => {
    expect(model.version).toBe(3);
    expect(model.info).toMatchObject({ version: 3, algorithm: 'RandomForest' });
  });

  it('refuses a file that is not an AralAlert model', () => {
    expect(() => loadModel({ hello: 'world' })).toThrow(/not an AralAlert model/);
  });

  it('refuses a model whose features differ from ours', () => {
    expect(() => loadModel({ ...bundle, features: ['attendance_rate'] })).toThrow(/features/);
  });
});

describe('predict', () => {
  it('gives a probability for each of the four risk levels, adding up to 1', () => {
    const result = model.predict(weak);
    expect(Object.keys(result.probabilities)).toEqual(RISK_LEVELS);
    const total = Object.values(result.probabilities).reduce((s, p) => s + p, 0);
    expect(total).toBeCloseTo(1, 10);
  });

  it('flags a clearly weak record as At-Risk', () => {
    expect(model.predict(weak).riskLevel).toBe('At-Risk');
  });

  it('rates a clearly strong record Excellent or Good', () => {
    expect(['Excellent', 'Good']).toContain(model.predict(strong).riskLevel);
  });

  it('gives the same result every time for the same input', () => {
    expect(model.predict(weak)).toEqual(model.predict(weak));
  });

  it('uses the At-Risk threshold stored in the model', () => {
    const alwaysFlag = loadModel({ ...bundle, decision: { atRiskThreshold: 0 } });
    expect(alwaysFlag.predict(strong).riskLevel).toBe('At-Risk');
  });

  it('records which model version made the prediction', () => {
    expect(model.predict(strong).modelVersion).toBe(3);
  });

  it('fills a missing midterm grade and marks the result as lower confidence', () => {
    const result = model.predict({ ...strong, midterm_grade: null });
    expect(result.imputedFields).toEqual(['midterm_grade']);
    expect(result.lowConfidence).toBe(true);
    expect(model.predict(strong).lowConfidence).toBe(false);
  });

  it('refuses a record that is missing a required value', () => {
    expect(() => model.predict({ ...strong, prelim_grade: null })).toThrow(/prelim_grade/);
  });

  it.each([
    ['attendance_rate', 101],
    ['attendance_rate', -1],
    ['prelim_grade', 0.5],
    ['prelim_grade', 5.5],
    ['study_hours_week', 41],
    ['participation', 11],
    ['midterm_grade', 6],
  ])('refuses %s = %s because it is outside the allowed range', (name, value) => {
    expect(() => model.predict({ ...strong, [name]: value })).toThrow(new RegExp(name));
  });

  it('refuses a participation score that is not a whole number', () => {
    expect(() => model.predict({ ...strong, participation: 7.5 })).toThrow(/participation/);
  });

  it('refuses Infinity and NaN', () => {
    expect(() => model.predict({ ...strong, quiz_avg: Infinity })).toThrow(/quiz_avg/);
    expect(() => model.predict({ ...strong, quiz_avg: Number.NaN })).toThrow(/quiz_avg/);
  });

  it('accepts numbers sent as text, as a form would send them', () => {
    expect(model.predict({ ...strong, quiz_avg: '96' })).toEqual(model.predict(strong));
  });

  it('accepts values exactly on the range limits', () => {
    expect(() =>
      model.predict({ ...strong, attendance_rate: 100, prelim_grade: 1, participation: 10 }),
    ).not.toThrow();
  });

  it('refuses a value that is not a number', () => {
    expect(() => model.predict({ ...strong, quiz_avg: 'high' })).toThrow(/quiz_avg/);
  });
});

describe('loadModelFromFile', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'aralalert-'));

  it('loads a saved model', async () => {
    const file = path.join(dir, 'model.json');
    writeFileSync(file, JSON.stringify(bundle));
    expect((await loadModelFromFile(file)).version).toBe(3);
  });

  it('fails loudly, naming the file, when the model is missing', async () => {
    await expect(loadModelFromFile(path.join(dir, 'nope.json'))).rejects.toThrow(/nope\.json/);
  });
});
