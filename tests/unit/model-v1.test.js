import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadModel } from '../../src/ml/predictor.js';

// Checks on the committed model file that the server loads at startup.
const file = 'models/model-v1.json';
const model = loadModel(JSON.parse(readFileSync(file, 'utf8')));

const strong = {
  attendance_rate: 98,
  study_hours_week: 16,
  prelim_grade: 1.25,
  midterm_grade: 1.5,
  quiz_avg: 95,
  activity_avg: 97,
  prev_gwa: 1.4,
  participation: 9,
};
const weak = {
  attendance_rate: 68,
  study_hours_week: 4,
  prelim_grade: 3.9,
  midterm_grade: 4.1,
  quiz_avg: 58,
  activity_avg: 63,
  prev_gwa: 3.2,
  participation: 4,
};

describe('models/model-v1.json', () => {
  it('loads as version 1', () => {
    expect(model.version).toBe(1);
  });

  it('stays small enough for the free server and the database', () => {
    expect(statSync(file).size).toBeLessThan(2 * 1024 * 1024);
  });

  it('gives four probabilities that add up to 1', () => {
    const { probabilities } = model.predict(strong);
    expect(Object.values(probabilities)).toHaveLength(4);
    expect(Object.values(probabilities).reduce((s, p) => s + p, 0)).toBeCloseTo(1, 10);
  });

  it('gives the same result for the same input', () => {
    expect(model.predict(weak)).toEqual(model.predict(weak));
  });

  it('flags a clearly weak record as At-Risk', () => {
    expect(model.predict(weak).riskLevel).toBe('At-Risk');
  });

  it('rates a clearly strong record Excellent or Good', () => {
    expect(['Excellent', 'Good']).toContain(model.predict(strong).riskLevel);
  });

  it('answers one prediction in well under a second', () => {
    const start = performance.now();
    model.predict(weak);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
