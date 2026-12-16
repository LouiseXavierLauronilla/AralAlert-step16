import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { loadModel } from '../../src/ml/predictor.js';
import { DEFAULT_MODEL_FILE, ROOT_DIR } from '../../src/paths.js';

// The app, the seed, the predict command and the tests all start from one default model file.
// These checks catch the mistake of training a new model and forgetting to point the app at it.
const modelsDir = path.join(ROOT_DIR, 'models');
const versionOf = (file) => Number(/^model-v(\d+)\.json$/.exec(file)?.[1]);
const newest = Math.max(...readdirSync(modelsDir).map(versionOf).filter(Number.isFinite));
const file = path.join(ROOT_DIR, DEFAULT_MODEL_FILE);
const bundle = JSON.parse(readFileSync(file, 'utf8'));

describe('the default model file', () => {
  it('is the newest model in models/', () => {
    expect(versionOf(path.basename(DEFAULT_MODEL_FILE))).toBe(newest);
    expect(bundle.version).toBe(newest);
  });

  it('is what the server loads when MODEL_PATH is not set', () => {
    expect(loadConfig({}).modelPath).toBe(DEFAULT_MODEL_FILE);
    expect(loadConfig({ MODEL_PATH: 'models/other.json' }).modelPath).toBe('models/other.json');
  });

  it('names the one subject it was trained for', () => {
    expect(bundle.subject).toMatchObject({ code: expect.any(String), name: expect.any(String) });
  });

  it('stays small enough for the free server and the database', () => {
    expect(statSync(file).size).toBeLessThan(2 * 1024 * 1024);
  });

  it('loads and gives four probabilities that add up to 1', () => {
    const model = loadModel(bundle);
    const { probabilities } = model.predict({
      attendance_rate: 85,
      study_hours_week: 8,
      prelim_grade: 2.5,
      midterm_grade: 2.75,
      quiz_avg: 78,
      activity_avg: 82,
      prev_gwa: 2.5,
      participation: 6,
    });
    expect(Object.values(probabilities)).toHaveLength(4);
    expect(Object.values(probabilities).reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 10);
  });
});
