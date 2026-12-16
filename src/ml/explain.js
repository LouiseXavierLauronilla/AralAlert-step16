// Says which inputs set a student apart. Each input is compared with the profile
// of a typical Good student (stored in the model file), measured in standard
// deviations, and weighted by how much the model relies on that input.
//
// The weight only breaks ties between similar gaps: an input the model barely
// uses still counts at a quarter of the top input's weight, so a very large gap
// in attendance is not hidden behind a small gap in the early-term grade.
//
// These are comparisons, not causes, and the wording says so.

import { FEATURES } from './config.js';

const MIN_GAP = 0.25; // standard deviations; smaller gaps are not worth mentioning
const MINOR_WEIGHT = 0.25;
const CONCERN_LEVELS = ['At-Risk', 'Average'];

const UNIT_TEXT = {
  '%': (n) => `${n}%`,
  h: (n) => `${n} h`,
  '/10': (n) => `${n}/10`,
  '': (n) => n.toFixed(2), // grades and GWA are written like 2.00
};

function show(feature, value) {
  const n = Number(Number(value).toFixed(2));
  return (UNIT_TEXT[feature.unit] ?? UNIT_TEXT[''])(n);
}

function sentence(feature, value, reference, direction) {
  return `${feature.label} is ${show(feature, value)}, ${direction} than the ${show(feature, reference)} of a typical Good student.`;
}

// Saved reasons are worded again from their numbers when they are read, so a
// wording fix also reaches predictions that are already in the database.
export function reasonText({ feature: name, value, reference, direction, text }) {
  const feature = FEATURES.find((f) => f.name === name);
  if (!feature || !Number.isFinite(value) || !Number.isFinite(reference)) return text;
  return sentence(feature, value, reference, direction);
}

// riskLevel decides the direction: concerns for At-Risk and Average students,
// strengths for Good and Excellent ones.
export function topReasons(bundle, row, { riskLevel, limit = 3 } = {}) {
  const wantWorse = CONCERN_LEVELS.includes(riskLevel);
  const importance = new Map(bundle.featureImportance.map((f) => [f.feature, f.importance]));
  const top = Math.max(...importance.values(), Number.EPSILON);

  const candidates = [];
  for (const feature of FEATURES) {
    const value = row[feature.name];
    if (value === null || value === undefined) continue;

    const reference = bundle.referenceProfile[feature.name];
    const std = bundle.preprocess.stds[bundle.features.indexOf(feature.name)];
    if (!Number.isFinite(reference) || !(std > 0)) continue;

    const better = (feature.higherIsBetter ? value - reference : reference - value) / std;
    const gap = Math.abs(better);
    if (gap < MIN_GAP || better < 0 !== wantWorse) continue;

    const weight = MINOR_WEIGHT + Math.max(importance.get(feature.name) ?? 0, 0) / top;
    const direction = wantWorse ? 'worse' : 'better';
    candidates.push({
      score: gap * weight,
      reason: {
        feature: feature.name,
        label: feature.label,
        value,
        reference,
        direction,
        text: sentence(feature, value, reference, direction),
      },
    });
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((c) => c.reason);
}
