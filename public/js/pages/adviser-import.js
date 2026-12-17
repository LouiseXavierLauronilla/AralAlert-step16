// Adviser: pick a section and a CSV file for the one subject of the system, upload it, and show
// either the scored summary or every problem by line and column. A second
// upload of the same class is a sync: missing students are removed only after
// the adviser confirms.

import { api, ApiError } from '../api.js';
import { initLayout } from '../layout.js';
import { announce, clear, clearFormErrors, el, showFormErrors, withBusy } from '../ui.js';
import { showSubject } from './subject.js';

const form = document.getElementById('import-form');
const result = document.getElementById('result');
const datalist = document.getElementById('my-sections');
const subjectInput = document.getElementById('subjectCode');
const subjectName = document.getElementById('subject-name');
const subjectHint = document.getElementById('subject-hint');
const sectionInput = document.getElementById('sectionCode');
const programInput = document.getElementById('program');
const yearInput = document.getElementById('yearLevel');
const confirmDialog = document.getElementById('confirm-dialog');

const LEVELS = [
  ['At-Risk', 'At-Risk', 'count--at-risk'],
  ['Average', 'Average', ''],
  ['Good', 'Good', ''],
  ['Excellent', 'Excellent', ''],
];

let sections = [];

// Picking an existing section fills in its program and year, so only a new code asks for them.
function syncSectionFields() {
  const code = sectionInput.value.trim().toUpperCase();
  const subjectCode = subjectInput.value;
  const known = sections.find((s) => s.code === code && s.subjectCode === subjectCode);
  if (known) {
    programInput.value = known.program;
    yearInput.value = String(known.yearLevel);
  }
  programInput.disabled = Boolean(known);
  yearInput.disabled = Boolean(known);
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(new Error('The file could not be read.')));
    reader.readAsText(file);
  });
}

function confirmRemovals(message) {
  return new Promise((resolve) => {
    document.getElementById('confirm-message').textContent = message;
    let answer = false;
    confirmDialog.addEventListener('close', () => resolve(answer), { once: true });
    document.getElementById('confirm-yes').onclick = () => {
      answer = true;
      confirmDialog.close();
    };
    document.getElementById('confirm-no').onclick = () => confirmDialog.close();
    confirmDialog.showModal();
  });
}

function showSummary(summary) {
  clear(result);
  result.className = 'result';
  const { students, section, byRisk } = summary;

  const counts = el(
    'ul',
    { class: 'result-counts', 'aria-label': 'Students by risk level' },
    LEVELS.map(([key, label, extra]) =>
      el(
        'li',
        { class: extra },
        el('strong', { text: String(byRisk[key] ?? 0) }),
        el('span', { text: label }),
      ),
    ),
  );

  const parts = [
    el('h2', { text: `${section.code}: ${students.total} students scored` }),
    el('p', {
      text: `${students.created} added, ${students.updated} updated, ${students.removed} removed${
        section.created ? '. The section was created.' : '.'
      }`,
    }),
    counts,
  ];
  if (summary.lowConfidence > 0) {
    parts.push(
      el('p', {
        text: `${summary.lowConfidence} of them have no midterm grade yet, so their results are less certain.`,
      }),
    );
  }
  parts.push(
    el(
      'div',
      { class: 'result-actions' },
      el('a', { class: 'button', href: '/adviser/dashboard', text: 'Open the worklist' }),
    ),
  );
  result.append(...parts);
  result.hidden = false;
}

function showProblems(error) {
  const details = error.details ?? {};
  clear(result);
  result.className = 'result result--error';

  const parts = [el('h2', { text: 'Nothing was saved' }), el('p', { text: error.message })];

  if (Array.isArray(details.errors) && details.errors.length > 0) {
    parts.push(
      el(
        'table',
        { class: 'problem-list' },
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            el('th', { scope: 'col', text: 'Line' }),
            el('th', { scope: 'col', text: 'Column' }),
            el('th', { scope: 'col', text: 'Problem' }),
          ),
        ),
        el(
          'tbody',
          {},
          details.errors.map((e) =>
            el(
              'tr',
              {},
              el('td', { text: String(e.line) }),
              el('td', { text: e.column ?? 'whole row' }),
              el('td', { text: e.message }),
            ),
          ),
        ),
      ),
    );
    if (details.errorsTruncated) {
      parts.push(
        el('p', { text: 'Only the first problems are shown. Fix these and upload again.' }),
      );
    }
  }
  result.append(...parts);
  result.hidden = false;
}

// The system has one subject, so the field is fixed text. The code still goes to the
// server in the hidden field, which checks it again. A dropdown can come back when a
// second subject has its own settings and its own trained model.
function fillSubject(subject) {
  if (!subject) return;
  subjectInput.value = subject.code;
  subjectName.value = `${subject.code} ${subject.name}`;
  subjectHint.textContent = 'Fixed. This model is trained only for this subject.';
  showSubject(subject);
}

async function loadSections() {
  try {
    const data = await api.get('/api/adviser/sections');
    sections = data.sections;
    fillSubject(data.subject);
  } catch {
    sections = []; // the section list is only a convenience
    subjectName.placeholder = 'The subject could not be loaded. Reload the page.';
  }
  datalist.replaceChildren(
    ...sections.map((s) =>
      el('option', {
        value: s.code,
        label: `${s.code} · ${s.subjectCode} (${s.studentCount} students)`,
      }),
    ),
  );
}

async function postImport(body) {
  try {
    return await api.post('/api/adviser/import', body);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CONFIRM_REMOVALS') throw error;
    const confirmed = await confirmRemovals(error.message);
    if (!confirmed) {
      throw new ApiError(409, {
        code: 'IMPORT_CANCELLED',
        message: 'Import cancelled. Nothing was saved.',
      });
    }
    return api.post('/api/adviser/import', { ...body, confirmRemovals: true });
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(form);
  result.hidden = true;
  announce('');

  const file = document.getElementById('file').files[0];
  if (!file) {
    showFormErrors(form, new ApiError(400, { fields: { file: 'Choose a CSV file.' } }));
    return;
  }

  const button = document.getElementById('import-submit');
  await withBusy(button, async () => {
    try {
      const csv = await readFileAsText(file);
      const body = {
        subjectCode: subjectInput.value,
        sectionCode: sectionInput.value,
        csv,
        program: programInput.disabled ? undefined : programInput.value,
        yearLevel: yearInput.value && !yearInput.disabled ? Number(yearInput.value) : undefined,
      };
      const summary = await postImport(body);
      showSummary(summary);
      announce(`Imported ${summary.students.total} students.`);
      await loadSections();
      syncSectionFields();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'IMPORT_CANCELLED') {
        announce(error.message);
      } else if (error instanceof ApiError && error.code === 'IMPORT_INVALID') {
        showProblems(error);
        announce('The file has problems. Nothing was saved.', { error: true });
      } else if (error instanceof ApiError) {
        showFormErrors(form, error);
      } else {
        showFormErrors(form, new ApiError(0, { message: error.message }));
      }
    }
  });
});

sectionInput.addEventListener('input', syncSectionFields);
sectionInput.addEventListener('change', syncSectionFields);

await initLayout();
await loadSections();
syncSectionFields();
