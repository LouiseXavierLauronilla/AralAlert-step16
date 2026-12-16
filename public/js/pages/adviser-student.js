// One student: the newest result, why, what to do, and earlier weeks.

import { api } from '../api.js';
import { initLayout } from '../layout.js';
import { announce, el } from '../ui.js';
import { day, LEVELS, percent, riskBadge } from './risk.js';
import { showSubject } from './subject.js';

const box = document.getElementById('student');
const id = location.pathname.split('/').pop();

const block = (title, ...children) =>
  el('section', { class: 'block' }, el('h2', { text: title }), ...children);

const bullets = (items, empty) =>
  items.length > 0
    ? el(
        'ul',
        { class: 'plain-list' },
        items.map((i) => el('li', { text: i.text })),
      )
    : el('p', { text: empty });

function result(latest) {
  const parts = [
    el('p', { class: 'result-level' }, riskBadge(latest.riskLevel)),
    el('p', { class: 'note', text: `Scored on ${day(latest.scoredAt)}` }),
  ];
  if (latest.lowConfidence) {
    parts.push(el('p', { text: 'No midterm grade yet, so this result is less certain.' }));
  }
  parts.push(
    el(
      'div',
      { class: 'votes', role: 'group', 'aria-label': 'How the model voted' },
      LEVELS.flatMap((level) => [
        riskBadge(level),
        el('progress', {
          max: 1,
          value: latest.probabilities[level],
          'aria-label': `${level} vote`,
        }),
        el('span', { text: percent(latest.probabilities[level]) }),
      ]),
    ),
  );
  return block('Latest result', ...parts);
}

const inputs = (values) =>
  block(
    "This term's records",
    el(
      'dl',
      { class: 'inputs' },
      values.map((i) =>
        el(
          'div',
          {},
          el('dt', { text: i.label }),
          el('dd', { text: i.value === null ? 'Not given yet' : `${i.value}${i.unit}` }),
        ),
      ),
    ),
  );

function history(weeks) {
  if (weeks.length === 0) {
    return block('Earlier weeks', el('p', { text: 'No earlier uploads yet.' }));
  }
  return block(
    'Earlier weeks',
    el(
      'table',
      { class: 'data-table' },
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          ['Date', 'Result', 'At-Risk vote'].map((text) => el('th', { scope: 'col', text })),
        ),
      ),
      el(
        'tbody',
        {},
        weeks.map((w) =>
          el(
            'tr',
            {},
            el('td', { text: day(w.scoredAt) }),
            el('td', {}, riskBadge(w.riskLevel)),
            el('td', { text: percent(w.atRiskShare) }),
          ),
        ),
      ),
    ),
  );
}

await initLayout();
try {
  const data = await api.get(`/api/adviser/students/${encodeURIComponent(id)}`);
  const { student, latest } = data;
  document.getElementById('student-name').textContent = `${student.firstName} ${student.lastName}`;
  document.getElementById('student-meta').textContent =
    `${student.studentNo} · ${student.sectionCode}`;
  showSubject(data.subject);

  const parts = latest
    ? [
        result(latest),
        block(
          'What sets this student apart',
          el('p', {
            class: 'note',
            text: 'Compared with a typical Good student. These are differences, not causes.',
          }),
          bullets(latest.topFactors, 'Nothing stands out.'),
        ),
        block('Suggested actions', bullets(latest.recommendations, 'No action suggested.')),
      ]
    : [block('Latest result', el('p', {}, riskBadge(null)))];
  box.replaceChildren(...parts, inputs(data.inputs), history(data.history));
} catch (error) {
  announce(error.message, { error: true });
}
