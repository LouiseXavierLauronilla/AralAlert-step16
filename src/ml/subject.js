// The one subject AralAlert is built for, and its grading rules.
//
// The model predicts the final grade in ONE named subject, so everything that
// belongs to that subject lives in this file: its name, its grading parts, how a
// percentage becomes a 1.00-5.00 grade, and the mix of grades we assume for the
// made-up class. To build the system for another subject, change this file and
// retrain (npm run generate-data, then npm run train).
//
// Every rule below came from notes the team collected about the CTU Student
// Handbook 2024 (the lecture-subject grading composition and the transmutation
// table). We have not checked them against the handbook or the subject's
// syllabus yet, so they are marked "to be confirmed" wherever they are shown.

import { gradeToRisk } from './config.js';

export const SUBJECT = {
  code: 'CC 316',
  name: 'Applications Development and Emerging Technologies',
  type: 'lecture',
  status: 'Grading rules to be confirmed against the syllabus and the class record',
};

// CTU grading composition for lecture subjects. The weights add up to 1.
export const GRADING_PARTS = [
  { key: 'quizzes', label: 'Quizzes', weight: 0.3 },
  { key: 'recitation', label: 'Graded oral recitation', weight: 0.2 },
  { key: 'projects', label: 'Projects, assignments, final reports', weight: 0.1 },
  { key: 'termExam', label: 'Term examination', weight: 0.4 },
];

// CTU transmutation table (BOR Resolution No. 81, s. 2019, as the team noted it).
// Each row: the highest and lowest percentage of a band, and the grades that go
// with them, in tenths (so 1.1 is 11) to keep the arithmetic exact. Inside a band
// the grade is spread evenly.
//
// The table we were given lists 99-95 and then 93-85, so 94% has no grade. We
// treat 94% as the top of the 1.6 band.
const BANDS = [
  { high: 99, low: 95, gradeAtHigh: 11, gradeAtLow: 15 },
  { high: 93, low: 85, gradeAtHigh: 16, gradeAtLow: 20 },
  { high: 84, low: 75, gradeAtHigh: 21, gradeAtLow: 25 },
  { high: 74, low: 50, gradeAtHigh: 26, gradeAtLow: 30 },
  { high: 49, low: 20, gradeAtHigh: 31, gradeAtLow: 40 },
  { high: 19, low: 0, gradeAtHigh: 41, gradeAtLow: 50 },
];

// Turns a percentage (0 to 100) into the 1.0-5.0 grade, to one decimal.
export function percentToGrade(percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100.5) {
    throw new RangeError(`Percentage must be from 0 to 100, got ${percent}`);
  }
  const whole = Math.round(percent);
  if (whole >= 100) return 1.0;
  if (whole === 94) return 1.6;
  const band = BANDS.find((b) => whole >= b.low && whole <= b.high);
  const span = band.high - band.low;
  const tenths =
    band.gradeAtHigh + ((band.high - whole) * (band.gradeAtLow - band.gradeAtHigh)) / span;
  return Math.round(tenths) / 10;
}

export const percentToRisk = (percent) => gradeToRisk(percentToGrade(percent));

// An assumed mix of final grades for the made-up class. We do not have the
// class's real numbers, so this is a labelled assumption, not a measurement:
// most students end up Good or Average and a minority fails.
export const GRADE_MIX = {
  Excellent: 0.1,
  Good: 0.35,
  Average: 0.4,
  'At-Risk': 0.15,
};

// Printed in the training report so nobody mistakes these settings for facts.
export const ASSUMPTIONS = [
  'The grading parts and the percentage-to-grade table come from the team’s notes on the CTU Student Handbook 2024 and are to be confirmed.',
  'The table skips 94%; we treat it as 1.6.',
  `The mix of final grades (${Object.entries(GRADE_MIX)
    .map(([level, share]) => `${level} ${Math.round(share * 100)}%`)
    .join(', ')}) is our assumption, not a count from a real class.`,
  'The students and their behavior are invented.',
];

// Everything about the subject that gets saved inside the model file, so a model
// always says which subject it was trained for and on what assumptions.
export const SUBJECT_PROFILE = {
  ...SUBJECT,
  gradingParts: GRADING_PARTS,
  gradeMix: GRADE_MIX,
  assumptions: ASSUMPTIONS,
};
