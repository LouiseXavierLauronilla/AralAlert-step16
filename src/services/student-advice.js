// What a student reads on their own "My status" page, written for the student.
//
// The adviser's page says "Offer a catch-up session" and "Talk to the student about
// absences". Here the same rules are spoken to the student, in the second person, in
// the same order and with the same inputs, so the two pages never disagree:
//
//   studentLevel(riskLevel)             the friendly label and grade range for a level
//   studentReasons(topFactors)          up to 3 sentences: how the student compares
//   studentActions({riskLevel, reasons})  1 to 3 short items: what to work on
//
// The inputs are what scoring saves (see scoring.js): `topFactors` is the list of
// { feature, direction: 'worse' | 'better', ... }. Only the input and its direction
// are used. The adviser's numbers, the vote shares and the follow-up notes never
// pass through here, so they cannot reach a student by accident.
//
// Sentences name the subject by its code, such as "CC 316".

import { FEATURES, RISK_BANDS } from '../ml/config.js';
import { SUBJECT } from '../ml/subject.js';

const MAX_REASONS = 3;
const MAX_ACTIONS = 3;

// The level's friendly wording and grade range come from RISK_BANDS, so the student
// page and the adviser screens use the same words.
export function studentLevel(riskLevel) {
  const band = RISK_BANDS.find((b) => b.level === riskLevel);
  return band ? { label: band.meaning, range: band.range } : null;
}

// How each input reads in a sentence. Grades use "weaker" and "stronger" because 1.00 is
// the best grade, so "lower" would sound like the good direction.
const PHRASES = {
  attendance_rate: ['your attendance is lower', 'your attendance is higher'],
  study_hours_week: ['you study fewer hours a week', 'you study more hours a week'],
  prelim_grade: ['your early-term grade is weaker', 'your early-term grade is stronger'],
  midterm_grade: ['your midterm grade is weaker', 'your midterm grade is stronger'],
  quiz_avg: ['your quiz average is lower', 'your quiz average is higher'],
  activity_avg: ['your activity average is lower', 'your activity average is higher'],
  prev_gwa: ['your previous semester GWA is weaker', 'your previous semester GWA is stronger'],
  participation: ['your participation rating is lower', 'your participation rating is higher'],
};
const DIRECTIONS = { worse: 0, better: 1 };

export function studentReasons(topFactors, { subject = SUBJECT } = {}) {
  return (topFactors ?? [])
    .filter((f) => PHRASES[f.feature] && f.direction in DIRECTIONS)
    .slice(0, MAX_REASONS)
    .map((f) => ({
      feature: f.feature,
      direction: f.direction,
      text: `Compared with students who are doing well in ${subject.code}, ${PHRASES[f.feature][DIRECTIONS[f.direction]]}.`,
    }));
}

// One student version of each of the adviser's rules (recommendations.js).
const BY_FEATURE = {
  attendance_rate: (s) =>
    `Try to attend every ${s.code} class. If something keeps you away, tell your adviser.`,
  prelim_grade: () =>
    'Review the topics from the early weeks of the term and ask for a catch-up session.',
  midterm_grade: () => 'Review the topics from the midterm exam and ask for a catch-up session.',
  quiz_avg: () => 'Practice more quiz questions on the topics you missed.',
  activity_avg: (s) =>
    `Check for ${s.code} activities you have not submitted and agree on a date with your adviser.`,
  study_hours_week: (s) => `Plan a weekly study schedule for ${s.code}.`,
  prev_gwa: () => 'Talk to your adviser if you need extra support.',
  participation: () => 'Join class discussions and check in with your instructor.',
};

const TALK_TO_ADVISER = 'Talk to your adviser this week and agree on a plan together.';
const nothingStandsOut = (s) =>
  `Nothing stands out yet. Keep checking your ${s.code} results each week.`;
const KEEP_IT_UP = 'Keep it up, and keep checking each week.';

// Same decision as suggestActions: only Average and At-Risk students get items to work
// on, only "worse" reasons lead to one, and an At-Risk student starts with a talk.
export function studentActions({ riskLevel, reasons, subject = SUBJECT }) {
  if (riskLevel !== 'At-Risk' && riskLevel !== 'Average') {
    return [{ feature: null, text: KEEP_IT_UP }];
  }

  const fromReasons = [];
  const seen = new Set();
  for (const reason of reasons ?? []) {
    const rule = BY_FEATURE[reason.feature];
    if (reason.direction !== 'worse' || !rule) continue;
    const text = rule(subject);
    if (seen.has(text)) continue;
    seen.add(text);
    fromReasons.push({ feature: reason.feature, text });
  }

  const items =
    riskLevel === 'At-Risk'
      ? [{ feature: null, text: TALK_TO_ADVISER }, ...fromReasons]
      : fromReasons;
  return items.length > 0
    ? items.slice(0, MAX_ACTIONS)
    : [{ feature: null, text: nothingStandsOut(subject) }];
}

// The five scores a student may see on "My status". Study hours, previous GWA and
// the participation rating stay off this list: they are not "your numbers" on that
// page, and they must not leak through the student API.
export const STUDENT_NUMBER_FEATURES = [
  'attendance_rate',
  'prelim_grade',
  'midterm_grade',
  'quiz_avg',
  'activity_avg',
];

export const PROTOTYPE_NOTE = 'This is a prototype estimate, not your grade. Talk to your adviser.';
export const MIDTERM_NOTE = 'Your midterm grade is not in yet, so this estimate is less certain.';
export const UNLINKED_MESSAGE =
  'Your account is not linked to a student record yet. Ask your adviser or admin.';
export const NO_PREDICTION_MESSAGE = 'Your adviser has not saved your grades yet.';
export const NOT_IN_CLASS_MESSAGE =
  'You are not in a class right now. If you think this is a mistake, ask your adviser.';

export function studentNumbers(record) {
  return FEATURES.filter((f) => STUDENT_NUMBER_FEATURES.includes(f.name)).map((f) => {
    const raw = record?.[f.name];
    return {
      feature: f.name,
      label: f.label,
      value: raw === undefined || raw === null ? null : Number(raw),
      unit: f.unit,
    };
  });
}

// The JSON for GET /api/student/status: only the fields the student page may show.
// Extra keys on a saved reason (value, vote share, adviser wording) are dropped
// by studentReasons, so they cannot reach the student.
export function studentStatus({
  riskLevel,
  topFactors,
  record,
  subject = SUBJECT,
  term = null,
  scoredAt = null,
}) {
  const reasons = studentReasons(topFactors, { subject });
  const numbers = studentNumbers(record);
  const midterm = numbers.find((n) => n.feature === 'midterm_grade');
  const midtermBlank = !midterm || midterm.value === null;
  return {
    subject: { code: subject.code, name: subject.name },
    term: term ? { schoolYear: term.schoolYear, semester: term.semester } : null,
    scoredAt: scoredAt ?? null,
    level: studentLevel(riskLevel),
    reasons,
    actions: studentActions({ riskLevel, reasons, subject }),
    numbers,
    note: PROTOTYPE_NOTE,
    midtermNote: midtermBlank ? MIDTERM_NOTE : null,
  };
}
