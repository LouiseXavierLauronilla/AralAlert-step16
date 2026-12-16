// Everything the AI needs to know about the Philippine grading scale and the
// input features. Grade bands differ between schools, so they live here only.

export const RISK_LEVELS = ['Excellent', 'Good', 'Average', 'At-Risk'];

export const LABEL_COLUMN = 'risk_level';

// Upper grade limit for each risk level (1.00 is the best grade).
export const RISK_BANDS = [
  { level: 'Excellent', maxGrade: 1.5, range: '1.00–1.50', meaning: 'On track for honors' },
  { level: 'Good', maxGrade: 2.25, range: '1.75–2.25', meaning: 'Doing well' },
  {
    level: 'Average',
    maxGrade: 3.0,
    range: '2.50–3.00',
    meaning: 'Passing, but close to the line',
  },
  {
    level: 'At-Risk',
    maxGrade: 5.0,
    range: 'Above 3.00',
    meaning: 'Needs attention',
  },
];

export const PASSING_GRADE = 3.0;
const GRADE_STEP = 0.25;

// higherIsBetter tells the explain step which direction is "bad" for a student.
export const FEATURES = [
  {
    name: 'attendance_rate',
    label: 'Attendance',
    unit: '%',
    min: 0,
    max: 100,
    higherIsBetter: true,
  },
  {
    name: 'study_hours_week',
    label: 'Study hours per week',
    unit: 'h',
    min: 0,
    max: 40,
    higherIsBetter: true,
  },
  {
    name: 'prelim_grade',
    label: 'Early-term grade',
    unit: '',
    min: 1,
    max: 5,
    higherIsBetter: false,
  },
  {
    name: 'midterm_grade',
    label: 'Midterm grade',
    unit: '',
    min: 1,
    max: 5,
    higherIsBetter: false,
    optional: true,
  },
  { name: 'quiz_avg', label: 'Quiz average', unit: '%', min: 0, max: 100, higherIsBetter: true },
  {
    name: 'activity_avg',
    label: 'Activity average',
    unit: '%',
    min: 0,
    max: 100,
    higherIsBetter: true,
  },
  {
    name: 'prev_gwa',
    label: 'Previous semester GWA',
    unit: '',
    min: 1,
    max: 5,
    higherIsBetter: false,
  },
  {
    name: 'participation',
    label: 'Participation',
    unit: '/10',
    min: 1,
    max: 10,
    higherIsBetter: true,
    integer: true,
  },
];

export const FEATURE_NAMES = FEATURES.map((f) => f.name);

// Maps a final grade to a risk level. Grades above 3.00 are failing, so they are
// At-Risk as they are; passing grades are rounded to the nearest 0.25 step first
// (so a computed 1.60 counts as 1.50, and 1.63 as 1.75).
export function gradeToRisk(grade) {
  if (!Number.isFinite(grade) || grade < 1 || grade > 5) {
    throw new RangeError(`Grade must be from 1.00 to 5.00, got ${grade}`);
  }
  if (grade > PASSING_GRADE) return 'At-Risk';
  const rounded = Math.round(grade / GRADE_STEP) * GRADE_STEP;
  return RISK_BANDS.find((band) => rounded <= band.maxGrade).level;
}
