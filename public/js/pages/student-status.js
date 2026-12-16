// The student's own "My status" page. It only reads GET /api/student/status, so
// follow-up notes, vote shares and other students cannot appear here. Markup is
// built with createElement and textContent, never innerHTML.

import { api } from '../api.js';
import { initLayout } from '../layout.js';
import { announce, el } from '../ui.js';
import { day } from './risk.js';
import { showSubject } from './subject.js';

const box = document.getElementById('status-page');

// The four ranges on the student page, with the friendly labels from student-advice.js.
// Other students' levels are never named; this is only the scale the estimate sits on.
const BANDS = [
  { range: '1.00–1.50', label: 'On track for honors', tone: 'excellent' },
  { range: '1.75–2.25', label: 'Doing well', tone: 'good' },
  { range: '2.50–3.00', label: 'Passing, but close to the line', tone: 'average' },
  { range: 'Above 3.00', label: 'Needs attention', tone: 'at-risk' },
];
const toneOf = (range) => BANDS.find((b) => b.range === range)?.tone ?? '';

const block = (title, ...children) =>
  el('section', { class: 'block' }, el('h2', { text: title }), ...children);

const bullets = (items) =>
  el(
    'ul',
    { class: 'plain-list' },
    items.map((i) => el('li', { text: i.text })),
  );

function scale(level) {
  return el(
    'ol',
    { class: 'standing-scale', 'aria-label': 'Projected final grade' },
    BANDS.map((band) => {
      const current = band.range === level.range;
      return el(
        'li',
        {
          class: `standing-band standing-band--${band.tone}${current ? ' standing-band--you' : ''}`,
          'aria-current': current ? 'true' : undefined,
        },
        current ? el('span', { class: 'visually-hidden', text: 'This is you. ' }) : null,
        el('span', { class: 'standing-band-range', text: band.range }),
        el('span', { class: 'standing-band-label', text: current ? level.label : band.label }),
      );
    }),
  );
}

function standing(data) {
  if (!data.level) {
    return block('Where you stand', el('p', { text: 'Your estimate is not available yet.' }));
  }
  const tone = toneOf(data.level.range);
  const parts = [
    el('p', {
      class: ['standing-label', tone && `standing--${tone}`].filter(Boolean).join(' '),
      text: data.level.label,
    }),
    scale(data.level),
  ];
  if (data.scoredAt) {
    parts.push(el('p', { class: 'note', text: `Scored on ${day(data.scoredAt)}` }));
  }
  if (data.midtermNote) parts.push(el('p', { text: data.midtermNote }));
  return block('Where you stand', ...parts);
}

const score = (n) => (n.value === null ? 'Not in yet' : `${n.value}${n.unit}`);

function numbers(items) {
  return block(
    'Your numbers',
    el(
      'dl',
      { class: 'numbers' },
      items.map((n) => el('div', {}, el('dt', { text: n.label }), el('dd', { text: score(n) }))),
    ),
  );
}

function showTerm(term) {
  document.getElementById('term-line').textContent = term
    ? `${term.semester} semester · ${term.schoolYear}`
    : '';
}

await initLayout();
try {
  const data = await api.get('/api/student/status');
  showSubject(data.subject);
  showTerm(data.term);

  const advice = [];
  if (data.reasons.length > 0) advice.push(block('Why this estimate', bullets(data.reasons)));
  advice.push(block('What to work on', bullets(data.actions)));

  box.replaceChildren(
    standing(data),
    el('div', { class: 'status-advice' }, ...advice),
    numbers(data.numbers),
    el('p', { class: 'note prototype-note', text: data.note }),
  );
} catch (error) {
  box.replaceChildren(el('p', { class: 'empty', text: error.message }));
  announce(error.message, { error: true });
}
