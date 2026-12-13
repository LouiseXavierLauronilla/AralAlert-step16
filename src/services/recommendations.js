// The suggested actions: a fixed list of rules, one per input, so an adviser can
// see exactly why the system suggests what it does. Wording lives here only.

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

const BY_FEATURE = {
  attendance_rate: {
    text: 'Talk to the student about absences and what keeps them from class.',
    interventionType: 'attendance check',
  },
  prelim_grade: {
    text: 'Offer a catch-up session on the lessons covered in the prelim exam.',
    interventionType: 'tutoring',
  },
  midterm_grade: {
    text: 'Offer a catch-up session on the lessons covered in the midterm exam.',
    interventionType: 'tutoring',
  },
  quiz_avg: {
    text: 'Give extra practice quizzes and go over the topics the student missed.',
    interventionType: 'extra practice',
  },
  activity_avg: {
    text: 'Check for missing activities and agree on a date to submit them.',
    interventionType: 'missing work',
  },
  study_hours_week: {
    text: 'Ask about study time and help the student plan a weekly study schedule.',
    interventionType: 'study plan',
  },
  prev_gwa: {
    text: "Review the student's earlier results and ask whether they need support, such as a guidance referral.",
    interventionType: 'guidance referral',
  },
  participation: {
    text: 'Invite the student to take part in class and check in one to one.',
    interventionType: 'class participation',
  },
};

const MEETING = {
  feature: null,
  text: 'Meet the student this week and agree on a recovery plan.',
  interventionType: 'meeting',
};
const WATCH_AVERAGE = {
  feature: null,
  text: 'Watch the next quiz and exam results. No single input stands out yet.',
  interventionType: 'monitoring',
};
const NO_ACTION = {
  feature: null,
  text: 'No action needed. Keep checking each week.',
  interventionType: 'monitoring',
};

const MAX_ACTIONS = 3;

// reasons: the output of topReasons. Only "worse" reasons lead to an action.
export function suggestActions({ riskLevel, reasons }) {
  if (riskLevel !== 'At-Risk' && riskLevel !== 'Average') return [NO_ACTION];

  const fromReasons = [];
  const seen = new Set();
  for (const reason of reasons) {
    const rule = BY_FEATURE[reason.feature];
    if (reason.direction !== 'worse' || !rule || seen.has(rule.text)) continue;
    seen.add(rule.text);
    fromReasons.push({ feature: reason.feature, ...rule });
  }

  const actions = riskLevel === 'At-Risk' ? [MEETING, ...fromReasons] : fromReasons;
  return actions.length > 0 ? actions.slice(0, MAX_ACTIONS) : [WATCH_AVERAGE];
}
