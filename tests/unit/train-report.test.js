import { describe, expect, it } from 'vitest';
import { formatReport } from '../../scripts/train.js';
import { trainModel } from '../../src/ml/trainer.js';
import { generateDataset } from '../../scripts/generate-dataset.js';
import { SUBJECT_PROFILE } from '../../src/ml/subject.js';

const bundle = trainModel(generateDataset({ rows: 200, seed: 2 }), {
  grid: { nEstimators: [5], maxFeatures: [0.5], maxDepth: [3, 4] },
  folds: 2,
  datasetName: 'tiny.csv',
  subject: SUBJECT_PROFILE,
});
const report = formatReport(bundle);

describe('formatReport', () => {
  it('names the dataset and the chosen settings', () => {
    expect(report).toContain('tiny.csv');
    expect(report).toContain('nEstimators=5');
  });

  it('shows every grid setting with its cross-validation score', () => {
    expect(report).toContain('maxDepth=3');
    expect(report).toContain('maxDepth=4');
  });

  it('shows test scores for each risk level and the confusion matrix', () => {
    for (const level of ['Excellent', 'Good', 'Average', 'At-Risk'])
      expect(report).toContain(level);
    expect(report).toMatch(/Confusion matrix/);
  });

  it('compares the forest with the Logistic Regression baseline', () => {
    expect(report).toMatch(/Logistic Regression/);
  });

  it('includes the three-algorithm comparison table when present and still formats older models', () => {
    expect(report).toContain('Algorithm comparison');
    expect(report).toContain('Random Forest');
    expect(report).toContain('Decision Tree');
    expect(report).toContain('Logistic Regression');
    expect(report).toContain('CV macro F1');
    expect(report).toContain('Test macro F1');
    expect(report).toContain('At-Risk recall');

    const older = formatReport({
      ...bundle,
      metrics: { ...bundle.metrics, comparison: undefined },
    });
    expect(older).not.toContain('Decision Tree');
    expect(older).toContain('Logistic Regression');
  });

  it('says whether each quality target was met', () => {
    expect(report).toMatch(/Macro F1 >= 0\.80: (met|NOT met)/);
    expect(report).toMatch(/At-Risk recall >= 0\.85: (met|NOT met)/);
    expect(report).toMatch(/Beats the baseline: (yes|no)/);
  });

  it('shows the At-Risk threshold and how it was chosen', () => {
    expect(report).toMatch(/At-Risk threshold: \d\.\d+/);
  });

  it('ranks the features by importance', () => {
    expect(report).toMatch(/Feature importance/);
    expect(report).toContain('attendance_rate');
  });

  it('names the subject the model is for and says its grading system is a sample', () => {
    expect(report).toContain('Subject: CC 316 Applications Development and Emerging Technologies');
    expect(report).toMatch(/sample grading system/i);
    expect(report).toMatch(/not CTU’s official/i);
  });

  it('lists the assumptions behind the made-up data', () => {
    expect(report).toMatch(/Assumptions:/);
    expect(report).toContain('The students and their behavior are invented.');
  });

  it('still works for a model trained without a subject', () => {
    const plain = formatReport({ ...bundle, subject: null });
    expect(plain).not.toMatch(/Subject:/);
    expect(plain).toContain('tiny.csv');
  });
});
