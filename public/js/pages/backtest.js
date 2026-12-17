// Back-test: upload a past class that has its real final grades, and see how the
// active model would have done on it. The file is sent, scored and answered; the
// server keeps nothing. Every score is checked here against the confusion matrix.

import { api, ApiError } from '../api.js';
import { initLayout } from '../layout.js';
import { announce, clear, clearFormErrors, el, showFormErrors, withBusy } from '../ui.js';
import { verifyMetrics } from './report-metrics.js';
import { riskBadge } from './risk.js';
import { showSubject } from './subject.js';

const form = document.getElementById('backtest-form');
const result = document.getElementById('result');

const score = (n) => n.toFixed(3);
const pct1 = (n) => `${(n * 100).toFixed(1)}%`;

const block = (title, ...children) =>
  el('section', { class: 'block' }, el('h2', { text: title }), ...children);

const table = (headings, rows) =>
  el(
    'div',
    { class: 'table-scroll' },
    el(
      'table',
      { class: 'data-table report-table' },
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          headings.map((text) => el('th', { scope: 'col', text })),
        ),
      ),
      el('tbody', {}, rows),
    ),
  );

const cell = (c) => (typeof c === 'string' ? el('td', { text: c }) : el('td', {}, c));
const row = (head, ...cells) => el('tr', {}, el('th', { scope: 'row' }, head), cells.map(cell));

function checkMark(matched) {
  return el('span', {
    class: matched ? 'self-check self-check--ok' : 'self-check self-check--mismatch',
    title: matched ? 'Recomputed from the confusion matrix' : 'Does not match the confusion matrix',
    text: matched ? '✓' : '✗',
  });
}

const checkedScore = (text, matched) => [el('span', { text }), ' ', checkMark(matched)];

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(new Error('The file could not be read.')));
    reader.readAsText(file);
  });
}

function scoreTable(r, check) {
  const { atRisk, modelTest } = r;
  const caught =
    atRisk.recall === null
      ? 'Not available'
      : [
          el('span', { text: `${pct1(atRisk.recall)} (${atRisk.caught} of ${atRisk.total})` }),
          ' ',
          checkMark(check.perClass['At-Risk'].matches.recall),
        ];
  return block(
    'Scores on this class',
    table(
      ['Score', 'This class', "Model's made-up test set"],
      [
        row(
          'Macro F1',
          checkedScore(score(r.macroF1), check.macroF1Matches),
          modelTest ? score(modelTest.macroF1) : 'None',
        ),
        row(
          'At-Risk students caught (recall)',
          caught,
          modelTest && modelTest.atRiskRecall !== null ? pct1(modelTest.atRiskRecall) : 'None',
        ),
        row(
          'Accuracy',
          checkedScore(pct1(r.accuracy), check.accuracyMatches),
          modelTest ? pct1(modelTest.accuracy) : 'None',
        ),
      ],
    ),
    el('p', {
      class: 'note',
      text: `If the model always said the level most students ended in, it would be right ${pct1(r.majorityAccuracy)} of the time. The model's accuracy should beat that.`,
    }),
  );
}

function perLevel(r, check) {
  return block(
    'Results by risk level',
    table(
      ['Level', 'Precision', 'Recall', 'F1', 'Students who ended here'],
      r.labels.map((level) => {
        const c = r.perClass[level];
        const m = check.perClass[level].matches;
        return row(
          riskBadge(level),
          checkedScore(score(c.precision), m.precision),
          checkedScore(score(c.recall), m.recall),
          checkedScore(score(c.f1), m.f1),
          String(c.support),
        );
      }),
    ),
    el(
      'p',
      { class: 'note' },
      check.allMatch
        ? [
            checkMark(true),
            ' Self-check passed: every score above was recomputed from the confusion matrix and matches.',
          ]
        : [
            checkMark(false),
            ' Self-check warning: one or more recomputed scores differ from the values the server sent.',
          ],
    ),
  );
}

function confusion(r) {
  return block(
    'Confusion matrix',
    el('p', {
      class: 'note',
      text: 'Each row is the level the student really ended in, from the final grade. Each column is what the model said from the inputs. Shaded cells are correct.',
    }),
    table(
      ['Really ended in', ...r.labels],
      r.confusionMatrix.map((counts, i) =>
        el(
          'tr',
          {},
          el('th', { scope: 'row' }, riskBadge(r.labels[i])),
          counts.map((n, j) => el('td', { class: i === j ? 'hit' : undefined, text: String(n) })),
        ),
      ),
    ),
  );
}

function showResult(r) {
  const check = verifyMetrics(r.confusionMatrix, r.labels, {
    accuracy: r.accuracy,
    macroF1: r.macroF1,
    perClass: r.perClass,
  });
  clear(result);
  result.className = 'result backtest-result';

  const parts = [
    el('h2', { text: `Back-test on ${r.rows} students, with model version ${r.modelVersion}` }),
    el('p', {
      class: 'banner',
      text: 'These scores describe this one class. They are not a promise for the next term, and a risk level is never a grade.',
    }),
  ];
  if (r.warnings.length > 0) {
    parts.push(
      el('h3', { text: 'Read these first' }),
      el(
        'ul',
        { class: 'warning-list' },
        r.warnings.map((text) => el('li', { text })),
      ),
    );
  }
  parts.push(
    scoreTable(r, check),
    perLevel(r, check),
    confusion(r),
    el('p', {
      class: 'note',
      text: 'Final grades became risk levels with the same table the model was trained on. Nothing from this file was saved.',
    }),
  );
  result.append(...parts);
  result.hidden = false;
}

function showProblems(error) {
  const details = error.details ?? {};
  clear(result);
  result.className = 'result result--error';

  const parts = [el('h2', { text: 'Nothing was scored' }), el('p', { text: error.message })];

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

  await withBusy(document.getElementById('backtest-submit'), async () => {
    try {
      const csv = await readFileAsText(file);
      const outcome = await api.post('/api/model/backtest', { csv });
      showResult(outcome);
      announce(`Back-test done on ${outcome.rows} students.`);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'BACKTEST_INVALID') {
        showProblems(error);
        announce('The file has problems. Nothing was scored.', { error: true });
      } else if (error instanceof ApiError) {
        showFormErrors(form, error);
      } else {
        showFormErrors(form, new ApiError(0, { message: error.message }));
      }
    }
  });
});

await initLayout();
try {
  const report = await api.get('/api/model/report');
  showSubject(report.subject, { none: '' });
} catch {
  // The subject line is only a reminder; the form still works without it.
}
