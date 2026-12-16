// The suggested actions: a fixed list of rules, one per input, so an adviser can
// see exactly why the system suggests what it does. Wording lives here only.
// Most rules name the subject (its code, such as "CC 316"), because the model
// predicts the final grade in one subject.

import { SUBJECT } from '../ml/subject.js';

export const INTERVENTION_TYPES = [
  'meeting',
  'attendance check',
  'tutoring',
  'extra practice',
  'missing work',
  'study plan',
  'guidance referral',
  'class participation',
  'monitoring',
];

// text(subject) gives the sentence for that subject.
const BY_FEATURE = {
  attendance_rate: {
    text: (s) => `Talk to the student about absences and what keeps them from ${s.code} class.`,
    interventionType: 'attendance check',
  },
  prelim_grade: {
    text: (s) =>
      `Offer a catch-up session on the ${s.code} lessons covered before the midterm exam.`,
    interventionType: 'tutoring',
  },
  midterm_grade: {
    text: (s) => `Offer a catch-up session on the ${s.code} lessons covered in the midterm exam.`,
    interventionType: 'tutoring',
  },
  quiz_avg: {
    text: (s) => `Give extra practice quizzes and go over the ${s.code} topics the student missed.`,
    interventionType: 'extra practice',
  },
  activity_avg: {
    text: (s) => `Check for missing ${s.code} activities and agree on a date to submit them.`,
    interventionType: 'missing work',
  },
  study_hours_week: {
    text: (s) =>
      `Ask about study time for ${s.code} and help the student plan a weekly study schedule.`,
    interventionType: 'study plan',
  },
  prev_gwa: {
    text: () =>
      "Review the student's earlier results and ask whether they need support, such as a guidance referral.",
    interventionType: 'guidance referral',
  },
  participation: {
    text: (s) => `Invite the student to take part in ${s.code} class and check in one to one.`,
    interventionType: 'class participation',
  },
};

const MEETING = {
  feature: null,
  text: 'Meet the student this week and agree on a recovery plan.',
  interventionType: 'meeting',
};
const watchAverage = (s) => ({
  feature: null,
  text: `Watch the next ${s.code} quiz and exam results. No single input stands out yet.`,
  interventionType: 'monitoring',
});
const NO_ACTION = {
  feature: null,
  text: 'No action needed. Keep checking each week.',
  interventionType: 'monitoring',
};

const MAX_ACTIONS = 3;

// reasons: the output of topReasons. Only "worse" reasons lead to an action.
export function suggestActions({ riskLevel, reasons, subject = SUBJECT }) {
  if (riskLevel !== 'At-Risk' && riskLevel !== 'Average') return [NO_ACTION];

  const fromReasons = [];
  const seen = new Set();
  for (const reason of reasons) {
    const rule = BY_FEATURE[reason.feature];
    if (reason.direction !== 'worse' || !rule) continue;
    const text = rule.text(subject);
    if (seen.has(text)) continue;
    seen.add(text);
    fromReasons.push({ feature: reason.feature, text, interventionType: rule.interventionType });
  }

  const actions = riskLevel === 'At-Risk' ? [MEETING, ...fromReasons] : fromReasons;
  return actions.length > 0 ? actions.slice(0, MAX_ACTIONS) : [watchAverage(subject)];
}

// A saved action is worded again from its input when it is read, so a wording
// change also reaches predictions that are already in the database. Actions that
// belong to no single input keep the sentence they were saved with.
export function actionText({ feature, text }, subject = SUBJECT) {
  const rule = BY_FEATURE[feature];
  return rule ? rule.text(subject) : text;
}
