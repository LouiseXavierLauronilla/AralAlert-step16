import { describe, expect, it } from 'vitest';
import { SUBJECT } from '../../src/ml/subject.js';
import { actionText, suggestActions } from '../../src/services/recommendations.js';

const OTHER = { code: 'XX 101', name: 'Another Subject' };
const worse = (feature) => ({ feature, direction: 'worse' });
const firstAction = (feature, subject) =>
  suggestActions({ riskLevel: 'Average', reasons: [worse(feature)], subject })[0];

describe('suggested actions name the subject', () => {
  it.each([
    [
      'attendance_rate',
      'Talk to the student about absences and what keeps them from CC 316 class.',
    ],
    [
      'prelim_grade',
      'Offer a catch-up session on the CC 316 lessons covered before the midterm exam.',
    ],
    [
      'midterm_grade',
      'Offer a catch-up session on the CC 316 lessons covered in the midterm exam.',
    ],
    ['quiz_avg', 'Give extra practice quizzes and go over the CC 316 topics the student missed.'],
    ['activity_avg', 'Check for missing CC 316 activities and agree on a date to submit them.'],
    [
      'study_hours_week',
      'Ask about study time for CC 316 and help the student plan a weekly study schedule.',
    ],
    ['participation', 'Invite the student to take part in CC 316 class and check in one to one.'],
  ])('words the %s rule with the subject code', (feature, text) => {
    expect(firstAction(feature).text).toBe(text);
  });

  it('keeps the previous-GWA rule about earlier results, not this subject', () => {
    expect(firstAction('prev_gwa').text).toMatch(/earlier results/);
  });

  it('uses the code of whichever subject it is given', () => {
    expect(firstAction('prelim_grade', OTHER).text).toContain('XX 101 lessons');
    expect(firstAction('prelim_grade', OTHER).text).not.toContain('CC 316');
  });

  it('uses the one subject of the system when none is given', () => {
    expect(firstAction('quiz_avg').text).toContain(SUBJECT.code);
  });

  it('names the subject when an Average student has no standout input', () => {
    const [action] = suggestActions({ riskLevel: 'Average', reasons: [] });
    expect(action).toMatchObject({ feature: null, interventionType: 'monitoring' });
    expect(action.text).toContain('CC 316');
  });

  it('never says a student is likely to fail', () => {
    const features = [
      'attendance_rate',
      'prelim_grade',
      'midterm_grade',
      'quiz_avg',
      'activity_avg',
      'study_hours_week',
      'prev_gwa',
      'participation',
    ];
    for (const riskLevel of ['At-Risk', 'Average']) {
      const actions = suggestActions({ riskLevel, reasons: features.map(worse) });
      for (const a of actions) expect(a.text).not.toMatch(/fail/i);
    }
  });
});

describe('actionText', () => {
  it('words a saved action again from its input, so old predictions get the new wording', () => {
    const saved = { feature: 'prelim_grade', text: 'Old words.', interventionType: 'tutoring' };
    expect(actionText(saved)).toBe(
      'Offer a catch-up session on the CC 316 lessons covered before the midterm exam.',
    );
    expect(actionText(saved, OTHER)).toContain('XX 101');
  });

  it('keeps the saved sentence when the action has no input or the input is unknown', () => {
    expect(actionText({ feature: null, text: 'As saved.' })).toBe('As saved.');
    expect(actionText({ feature: 'gone', text: 'As saved.' })).toBe('As saved.');
  });
});
