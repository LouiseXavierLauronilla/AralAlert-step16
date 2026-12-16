import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadModel } from '../../src/ml/predictor.js';
import { scoreRecord } from '../../src/services/scoring.js';

const bundle = JSON.parse(readFileSync('models/model-v1.json', 'utf8'));
const weak = {
  attendance_rate: 55,
  study_hours_week: 2,
  prelim_grade: 4.4,
  midterm_grade: 4.5,
  quiz_avg: 50,
  activity_avg: 48,
  prev_gwa: 3.9,
  participation: 2,
};
const actionsOf = (model) => scoreRecord(model, weak).recommendations.map((a) => a.text);

describe('scoreRecord', () => {
  it('words the actions for the subject the model was trained for', () => {
    const model = loadModel({ ...bundle, subject: { code: 'XX 101', name: 'Another Subject' } });
    const texts = actionsOf(model);
    expect(texts.length).toBeGreaterThanOrEqual(2);
    expect(texts.slice(1).some((t) => t.includes('XX 101'))).toBe(true);
  });

  it('uses the one subject of the system for a model file that names none', () => {
    const texts = actionsOf(loadModel(bundle));
    expect(texts.slice(1).some((t) => t.includes('CC 316'))).toBe(true);
  });
});
