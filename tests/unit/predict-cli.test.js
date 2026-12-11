import { describe, expect, it } from 'vitest';
import { EXAMPLES, buildRecord, formatPrediction } from '../../scripts/predict.js';
import { FEATURE_NAMES } from '../../src/ml/config.js';

describe('EXAMPLES', () => {
  it('gives every example a value for each of the eight features', () => {
    for (const record of Object.values(EXAMPLES)) {
      expect(Object.keys(record)).toEqual(FEATURE_NAMES);
    }
  });
});

describe('buildRecord', () => {
  it('starts from a named example', () => {
    expect(buildRecord(['--example', 'weak'])).toEqual(EXAMPLES.weak);
  });

  it('lets a flag change one value of the example, as a number', () => {
    const record = buildRecord(['--example', 'weak', '--attendance_rate', '90']);
    expect(record.attendance_rate).toBe(90);
    expect(record.prelim_grade).toBe(EXAMPLES.weak.prelim_grade);
  });

  it('takes every value from flags when no example is given', () => {
    const flags = FEATURE_NAMES.flatMap((name) => [`--${name}`, String(EXAMPLES.strong[name])]);
    expect(buildRecord(flags)).toEqual(EXAMPLES.strong);
  });

  it('treats "none" as a missing value, for the midterm grade before midterms', () => {
    expect(
      buildRecord(['--example', 'strong', '--midterm_grade', 'none']).midterm_grade,
    ).toBeNull();
  });

  it('refuses an example name that does not exist', () => {
    expect(() => buildRecord(['--example', 'nope'])).toThrow(/weak, strong, no-midterm/);
  });

  it('refuses a flag that is not one of the eight features', () => {
    expect(() => buildRecord(['--example', 'weak', '--colour', 'red'])).toThrow();
  });

  it('refuses a value that is not a number', () => {
    expect(() => buildRecord(['--example', 'weak', '--quiz_avg', 'high'])).toThrow(/quiz_avg/);
  });
});

describe('formatPrediction', () => {
  const result = {
    riskLevel: 'At-Risk',
    probabilities: { Excellent: 0, Good: 0.02, Average: 0.1, 'At-Risk': 0.88 },
    imputedFields: [],
    lowConfidence: false,
    modelVersion: 1,
  };

  it('shows the risk level and the model version', () => {
    expect(formatPrediction(result)).toContain('At-Risk (model v1)');
  });

  it('shows each level as a percentage', () => {
    const text = formatPrediction(result);
    expect(text).toMatch(/Excellent\s+0%/);
    expect(text).toMatch(/At-Risk\s+88%/);
  });

  it('says so when the result is lower confidence because the midterm was missing', () => {
    const text = formatPrediction({
      ...result,
      lowConfidence: true,
      imputedFields: ['midterm_grade'],
    });
    expect(text).toMatch(/Lower confidence/);
    expect(text).toContain('midterm_grade');
  });

  it('does not mention confidence when nothing was missing', () => {
    expect(formatPrediction(result)).not.toMatch(/confidence/i);
  });
});
