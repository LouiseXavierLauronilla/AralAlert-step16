// The adviser's home page: every student this term, those who need help first.

import { api } from '../api.js';
import { initLayout } from '../layout.js';
import { announce, el } from '../ui.js';
import { LEVELS, percent, riskBadge } from './risk.js';
import { showSubject } from './subject.js';

const list = document.getElementById('worklist');
const counts = document.getElementById('counts');
const filter = document.getElementById('section-filter');

let students = [];

const cell = (label, ...children) => el('td', { 'data-label': label }, ...children);

const MOVED_LABELS = {
  better: { class: 'move-tag move-tag--better', text: '↑ Improved' },
  worse: { class: 'move-tag move-tag--worse', text: '↓ Worse' },
};

function row(s) {
  const risk = [riskBadge(s.riskLevel)];
  const tags = [];
  if (MOVED_LABELS[s.moved]) {
    tags.push(el('span', MOVED_LABELS[s.moved]));
  }
  if (s.borderline) {
    tags.push(el('span', { class: 'borderline-tag', text: 'Borderline' }));
  }
  if (tags.length > 0) {
    risk.push(el('div', { class: 'risk-tags' }, tags));
  }
  if (s.riskLevel) {
    risk.push(el('div', { class: 'note', text: `${percent(s.atRiskShare)} At-Risk vote` }));
  }
  if (s.lowConfidence) {
    risk.push(el('div', { class: 'note', text: 'Less certain: no midterm yet' }));
  }

  return el(
    'tr',
    {},
    el(
      'td',
      {},
      el('a', {
        class: 'student-name',
        href: `/adviser/students/${s.id}`,
        text: `${s.lastName}, ${s.firstName}`,
      }),
      el('span', { class: 'note', text: `${s.studentNo} · ${s.sectionCode}` }),
    ),
    cell('Risk', ...risk),
    cell('Top reason', s.topReason ?? 'No reason to show'),
    cell('Suggested action', s.action ?? 'None yet'),
  );
}

function render() {
  const shown = filter.value ? students.filter((s) => s.sectionCode === filter.value) : students;

  counts.replaceChildren(
    ...LEVELS.map((level) =>
      el('li', {}, riskBadge(level), ` ${shown.filter((s) => s.riskLevel === level).length}`),
    ),
  );

  if (students.length === 0) {
    counts.replaceChildren();
    list.replaceChildren(
      el('p', { text: 'No students yet. Import a CSV to start.' }),
      el(
        'div',
        { class: 'form-actions' },
        el('a', { class: 'button', href: '/adviser/import', text: 'Import class records' }),
      ),
    );
    return;
  }

  list.replaceChildren(
    el(
      'table',
      { class: 'data-table worklist' },
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          ['Student', 'Risk', 'Top reason', 'Suggested action'].map((text) =>
            el('th', { scope: 'col', text }),
          ),
        ),
      ),
      el('tbody', {}, shown.map(row)),
    ),
  );
}

filter.addEventListener('change', render);

await initLayout();
try {
  const data = await api.get('/api/adviser/worklist');
  students = data.students;
  showSubject(data.subject);
  const codes = [...new Set(students.map((s) => s.sectionCode))].sort();
  filter.append(...codes.map((code) => el('option', { value: code, text: code })));
  render();
} catch (error) {
  announce(error.message, { error: true });
}
