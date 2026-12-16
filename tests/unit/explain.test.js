import { describe, expect, it } from 'vitest';
import { topReasons, reasonText } from '../../src/ml/explain.js';
import { suggestActions, INTERVENTION_TYPES } from '../../src/services/recommendations.js';
import { FEATURE_NAMES } from '../../src/ml/config.js';

// A small made-up model file: only the parts the explanation reads.
const bundle = {
  features: FEATURE_NAMES,
  referenceProfile: {
    attendance_rate: 90,
    study_hours_week: 12,
    prelim_grade: 2,
    midterm_grade: 2,
    quiz_avg: 85,
    activity_avg: 88,
    prev_gwa: 2,
    participation: 8,
  },
  preprocess: { stds: [8, 4.5, 1, 0.9, 13, 13, 0.76, 1.9] },
  featureImportance: [
    { feature: 'prelim_grade', importance: 0.24 },
    { feature: 'midterm_grade', importance: 0.1 },
    { feature: 'prev_gwa', importance: 0.03 },
    { feature: 'quiz_avg', importance: 0.01 },
    { feature: 'attendance_rate', importance: 0.01 },
    { feature: 'activity_avg', importance: 0.006 },
    { feature: 'study_hours_week', importance: 0.001 },
    { feature: 'participation', importance: -0.007 },
  ],
};

const typicalGood = { ...bundle.referenceProfile };
const weak = {
  attendance_rate: 55,
  study_hours_week: 3,
  prelim_grade: 4.2,
  midterm_grade: null,
  quiz_avg: 50,
  activity_avg: 60,
  prev_gwa: 3.4,
  participation: 3,
};

describe('topReasons', () => {
  it('lists the inputs that set an At-Risk student apart, worst first, at most three', () => {
    const reasons = topReasons(bundle, weak, { riskLevel: 'At-Risk' });
    expect(reasons).toHaveLength(3);
    expect(reasons.every((r) => r.direction === 'worse')).toBe(true);
    expect(reasons[0].feature).toBe('prelim_grade');
    expect(reasons[0]).toMatchObject({ label: 'Early-term grade', value: 4.2, reference: 2 });
  });

  it('lets a very large gap in a minor input outrank a small gap in a major one', () => {
    const row = { ...typicalGood, prelim_grade: 2.3, attendance_rate: 40 };
    const [first] = topReasons(bundle, row, { riskLevel: 'At-Risk' });
    expect(first.feature).toBe('attendance_rate');
  });

  it('skips an input that was left blank', () => {
    const reasons = topReasons(bundle, weak, { riskLevel: 'At-Risk', limit: 8 });
    expect(reasons.map((r) => r.feature)).not.toContain('midterm_grade');
  });

  it('ignores gaps smaller than a quarter of a standard deviation', () => {
    const row = { ...typicalGood, quiz_avg: 84 };
    expect(topReasons(bundle, row, { riskLevel: 'Average' })).toEqual([]);
  });

  it('names strengths for a Good or Excellent student', () => {
    const strong = { ...typicalGood, prelim_grade: 1.0, attendance_rate: 100 };
    const reasons = topReasons(bundle, strong, { riskLevel: 'Excellent' });
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons.every((r) => r.direction === 'better')).toBe(true);
    expect(reasons[0].feature).toBe('prelim_grade');
  });

  it('words each reason as a comparison, not as a cause', () => {
    const [prelim, , attendance] = topReasons(bundle, weak, { riskLevel: 'At-Risk', limit: 5 });
    expect(prelim.text).toBe(
      'Early-term grade is 4.20, worse than the 2.00 of a typical Good student.',
    );
    expect(attendance.text).toMatch(/%/);
    expect(prelim.text).not.toMatch(/because|caused/i);
  });

  it('shows units for percentages, hours and ratings', () => {
    const reasons = topReasons(bundle, weak, { riskLevel: 'At-Risk', limit: 8 });
    const text = Object.fromEntries(reasons.map((r) => [r.feature, r.text]));
    expect(text.attendance_rate).toBe(
      'Attendance is 55%, worse than the 90% of a typical Good student.',
    );
    expect(text.study_hours_week).toBe(
      'Study hours per week is 3 h, worse than the 12 h of a typical Good student.',
    );
    expect(text.participation).toBe(
      'Participation is 3/10, worse than the 8/10 of a typical Good student.',
    );
  });
});

describe('reasonText', () => {
  const saved = {
    feature: 'prelim_grade',
    value: 4.2,
    reference: 2,
    direction: 'worse',
    text: 'Early-term grade is 4.2, worse than the 2 of a typical Good student.',
  };

  it('words a saved reason again from its numbers', () => {
    expect(reasonText(saved)).toBe(
      'Early-term grade is 4.20, worse than the 2.00 of a typical Good student.',
    );
  });

  it('keeps the saved sentence when the numbers or the input are unknown', () => {
    expect(reasonText({ feature: 'attendance_rate', text: 'As saved.' })).toBe('As saved.');
    expect(reasonText({ ...saved, feature: 'gone', text: 'As saved.' })).toBe('As saved.');
  });
});

describe('suggestActions', () => {
  const reasons = topReasons(bundle, weak, { riskLevel: 'At-Risk' });

  it('starts an At-Risk student with a meeting, then one action per top reason', () => {
    const actions = suggestActions({ riskLevel: 'At-Risk', reasons });
    expect(actions).toHaveLength(3);
    expect(actions[0]).toMatchObject({ feature: null, interventionType: 'meeting' });
    expect(actions[1].feature).toBe(reasons[0].feature);
    expect(actions[2].feature).toBe(reasons[1].feature);
  });

  it('turns low attendance into a talk about absences', () => {
    const only = [{ feature: 'attendance_rate', direction: 'worse' }];
    const [action] = suggestActions({ riskLevel: 'Average', reasons: only });
    expect(action.text).toMatch(/absences/i);
    expect(action.interventionType).toBe('attendance check');
  });

  it('always returns at least one action, with a known type', () => {
    for (const riskLevel of ['Excellent', 'Good', 'Average', 'At-Risk']) {
      const actions = suggestActions({ riskLevel, reasons: [] });
      expect(actions.length).toBeGreaterThanOrEqual(1);
      for (const a of actions) expect(INTERVENTION_TYPES).toContain(a.interventionType);
    }
  });

  it('asks for nothing special from a Good student', () => {
    const [action] = suggestActions({ riskLevel: 'Good', reasons: [] });
    expect(action).toMatchObject({ feature: null, interventionType: 'monitoring' });
  });

  it('never suggests the same thing twice', () => {
    const dup = [
      { feature: 'prelim_grade', direction: 'worse' },
      { feature: 'midterm_grade', direction: 'worse' },
      { feature: 'quiz_avg', direction: 'worse' },
    ];
    const actions = suggestActions({ riskLevel: 'Average', reasons: dup });
    expect(new Set(actions.map((a) => a.text)).size).toBe(actions.length);
  });
});
