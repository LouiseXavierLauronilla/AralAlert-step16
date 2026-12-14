// Shared by the worklist, student and report pages: how a risk level, a share
// and a date are written.

import { el } from '../ui.js';

export const LEVELS = ['At-Risk', 'Average', 'Good', 'Excellent'];

const CLASS_FOR = {
  'At-Risk': 'risk--at-risk',
  Average: 'risk--average',
  Good: 'risk--good',
  Excellent: 'risk--excellent',
};

// The word always shows, so the level never depends on color alone.
export function riskBadge(level) {
  if (!level) return el('span', { class: 'risk risk--none', text: 'Not scored yet' });
  return el('span', { class: `risk ${CLASS_FOR[level]}`, text: level });
}

export const percent = (share) => `${Math.round(share * 100)}%`;

export const day = (value) =>
  new Date(value).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
