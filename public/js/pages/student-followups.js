// The follow-up log on the student page: add a note, see the history and move a
// note from open to done. Loaded by student.html next to adviser-student.js,
// which already draws the top bar.

import { api, ApiError } from '../api.js';
import { clearFormErrors, el, readForm, showFormErrors, withBusy } from '../ui.js';
import { day } from './risk.js';

const section = document.getElementById('follow-ups');
const id = location.pathname.split('/').pop();
const base = `/api/adviser/students/${encodeURIComponent(id)}/followups`;

const STATUSES = [
  ['open', 'Open'],
  ['in progress', 'In progress'],
  ['done', 'Done'],
];

const message = el('p', { class: 'status-line', role: 'status' });
const history = el('div');
let followups = [];

function say(text, { error = false } = {}) {
  message.textContent = text;
  message.dataset.kind = error ? 'error' : 'info';
}

const statusOptions = (selected) =>
  STATUSES.map(([value, label]) =>
    el('option', { value, selected: value === selected, text: label }),
  );

const field = (label, control, inputId) =>
  el(
    'div',
    { class: 'field' },
    el('label', { for: inputId, text: label }),
    control,
    el('p', { class: 'field-error', id: `${inputId}-error`, hidden: true }),
  );

function item(followup) {
  const select = el(
    'select',
    { 'aria-label': `Status of the note from ${day(followup.createdAt)}` },
    statusOptions(followup.status),
  );
  select.addEventListener('change', async () => {
    try {
      const { followup: changed } = await api.patch(`${base}/${followup.id}`, {
        status: select.value,
      });
      Object.assign(followup, changed);
      say('Status saved.');
    } catch (error) {
      select.value = followup.status;
      say(error.message, { error: true });
    }
  });

  return el(
    'li',
    {},
    el(
      'div',
      { class: 'followup-head' },
      el('span', {
        class: 'note',
        text: [day(followup.createdAt), followup.author].filter(Boolean).join(' · '),
      }),
      select,
    ),
    el('p', { class: 'followup-text', text: followup.notes }),
    followup.followUpDate
      ? el('p', {
          class: 'note',
          // T00:00:00 keeps the day the same in every time zone
          text: `Follow up on ${day(`${followup.followUpDate}T00:00:00`)}`,
        })
      : null,
  );
}

function renderHistory() {
  history.replaceChildren(
    followups.length === 0
      ? el('p', { text: 'No follow-up notes yet.' })
      : el('ul', { class: 'followup-list' }, followups.map(item)),
  );
}

function buildForm() {
  const button = el('button', { class: 'button', type: 'submit', text: 'Save note' });
  const form = el(
    'form',
    { class: 'followup-form', novalidate: true },
    el('p', { class: 'form-error', role: 'alert', tabindex: '-1', hidden: true }),
    field(
      'Note',
      el('textarea', { id: 'followup-notes', name: 'notes', rows: 3, maxlength: 2000 }),
      'followup-notes',
    ),
    el(
      'div',
      { class: 'followup-pair' },
      field(
        'Status',
        el('select', { id: 'followup-status', name: 'status' }, statusOptions('open')),
        'followup-status',
      ),
      field(
        'Follow-up date (optional)',
        el('input', { id: 'followup-date', name: 'followUpDate', type: 'date' }),
        'followup-date',
      ),
    ),
    el('div', { class: 'form-actions' }, button),
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormErrors(form);
    say('');
    await withBusy(button, async () => {
      try {
        const { followup } = await api.post(base, readForm(form));
        followups.unshift(followup);
        form.reset();
        renderHistory();
        say('Note saved.');
      } catch (error) {
        if (error instanceof ApiError) showFormErrors(form, error);
        else say(error.message, { error: true });
      }
    });
  });
  return form;
}

try {
  ({ followups } = await api.get(base));
  section.append(el('h2', { text: 'Follow-ups' }), buildForm(), message, history);
  renderHistory();
} catch (error) {
  // A 404 means the page itself already says this student is not here.
  if (error.status !== 404) {
    say(error.message, { error: true });
    section.append(message);
  }
}
