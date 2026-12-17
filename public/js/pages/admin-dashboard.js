// The admin's home page: totals only, no student is named here.

import { api } from '../api.js';
import { initLayout } from '../layout.js';
import { el } from '../ui.js';
import { LEVELS, day, riskBadge } from './risk.js';
import { showSubject } from './subject.js';

const area = document.getElementById('overview');
const count = new Intl.NumberFormat('en-PH');

const ROLE_ROWS = [
  ['admin', 'Admins'],
  ['adviser', 'Advisers'],
  ['student', 'Student accounts'],
];

const plural = (n, one, many) => `${count.format(n)} ${n === 1 ? one : many}`;
const block = (title, ...children) =>
  el('section', { class: 'block' }, el('h2', { text: title }), ...children);

function table(titles, rows) {
  return el(
    'table',
    { class: 'data-table totals' },
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        titles.map((text) => el('th', { scope: 'col', text })),
      ),
    ),
    el(
      'tbody',
      {},
      rows.map((cells) =>
        el(
          'tr',
          {},
          cells.map((value, i) => el('td', { 'data-label': titles[i], text: String(value) })),
        ),
      ),
    ),
  );
}

// Things an admin can act on. Returns null when there is nothing.
function attention({ accounts, term, sections, model }) {
  const items = [];
  const noAdviser = sections.filter((s) => !s.adviser).length;
  if (!model) items.push(['No AI model is active, so nothing can be scored.']);
  if (!term) items.push(['No current term is set, so there are no sections or results to count.']);
  if (noAdviser > 0) {
    items.push([plural(noAdviser, 'section has no adviser.', 'sections have no adviser.')]);
  }
  if (accounts.tempPassword > 0) {
    items.push([
      `${plural(accounts.tempPassword, 'account still uses', 'accounts still use')} a temporary password. `,
      el('a', { href: '/admin/users', text: 'See users' }),
    ]);
  }
  if (accounts.unlinkedStudents > 0) {
    items.push([
      `${plural(accounts.unlinkedStudents, 'student account is', 'student accounts are')} not linked to a class record, so the student cannot see their own status. `,
      el('a', { href: '/admin/users?role=student', text: 'Link them under Users' }),
    ]);
  }
  if (items.length === 0) return null;
  return block(
    'Needs attention',
    el(
      'ul',
      { class: 'attention' },
      items.map((parts) => el('li', {}, ...parts)),
    ),
  );
}

function students({ sections, risk }) {
  const total = sections.reduce((sum, s) => sum + s.students, 0);
  return block(
    'Students on class lists',
    el('p', { text: `${plural(total, 'student', 'students')} this term, by latest result.` }),
    el(
      'ul',
      { class: 'risk-totals' },
      LEVELS.map((level) =>
        el('li', {}, riskBadge(level), el('strong', { text: count.format(risk[level]) })),
      ),
      el('li', {}, riskBadge(null), el('strong', { text: count.format(risk.notScored) })),
    ),
  );
}

function sectionList({ sections }) {
  if (sections.length === 0) {
    return block(
      'Sections',
      el('p', { text: 'No sections yet. An adviser creates one by importing a class list.' }),
    );
  }
  return block(
    'Sections',
    table(
      ['Section', 'Adviser', 'Students'],
      sections.map((s) => [s.code, s.adviser ?? 'No adviser', count.format(s.students)]),
    ),
  );
}

function accountList({ accounts }) {
  return block(
    'Accounts',
    table(
      ['Role', 'Active', 'Inactive'],
      ROLE_ROWS.map(([role, label]) => [label, accounts[role].active, accounts[role].inactive]),
    ),
    el('p', {}, el('a', { href: '/admin/users', text: 'Manage users' })),
  );
}

function modelCard({ model }) {
  if (!model) return block('Model in use', el('p', { text: 'No model is active.' }));
  return block(
    'Model in use',
    model.synthetic &&
      el(
        'p',
        { class: 'prototype' },
        el('strong', { text: 'Prototype. ' }),
        'Trained on computer-generated records, not real CTU students.',
      ),
    el('p', {
      text: `Version ${model.version}, ${model.algorithm === 'RandomForest' ? 'Random Forest' : model.algorithm}, trained on ${day(model.trainedAt)} with ${count.format(model.rows)} records.`,
    }),
    el('p', {}, el('a', { href: '/model-report', text: 'Read the model report' })),
  );
}

async function load() {
  try {
    const data = await api.get('/api/admin/overview');
    showSubject(data.subject);
    if (data.term) {
      document.getElementById('term').textContent =
        `${data.term.semester} semester, ${data.term.schoolYear}`;
    }
    area.replaceChildren(
      ...[
        attention(data),
        students(data),
        sectionList(data),
        accountList(data),
        modelCard(data),
      ].filter(Boolean),
    );
  } catch (error) {
    area.replaceChildren(
      el('p', { text: `The totals could not be loaded. ${error.message}` }),
      el('button', { type: 'button', class: 'button', text: 'Try again', onclick: load }),
    );
  }
}

await initLayout();
await load();
