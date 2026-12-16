// What the active model learned from, its test scores, and what we do not claim.

import { api } from '../api.js';
import { initLayout } from '../layout.js';
import { announce, el } from '../ui.js';
import { computePercentages, verifyMetrics } from './report-metrics.js';
import { percent, riskBadge } from './risk.js';
import { showSubject } from './subject.js';

const box = document.getElementById('report');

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

const score = (n) => n.toFixed(3);
const pct1 = (n) => `${(n * 100).toFixed(1)}%`;

const LEVEL_FILL_CLASS = {
  Excellent: 'bar-fill--excellent',
  Good: 'bar-fill--good',
  Average: 'bar-fill--average',
  'At-Risk': 'bar-fill--at-risk',
};

function cssBar(percentValue, fillClass = '') {
  const fill = el('div', {
    class: ['bar-fill', fillClass].filter(Boolean).join(' '),
  });
  fill.style.width = `${Math.max(0, Math.min(100, percentValue)).toFixed(2)}%`;
  return el('div', { class: 'bar-track', 'aria-hidden': 'true' }, fill);
}

function checkMark(matched) {
  return el('span', {
    class: matched ? 'self-check self-check--ok' : 'self-check self-check--mismatch',
    title: matched ? 'Recomputed from the confusion matrix' : 'Does not match the confusion matrix',
    text: matched ? '✓' : '✗',
  });
}

const checkedScore = (text, matched) => [el('span', { text }), ' ', checkMark(matched)];

function banner(report) {
  if (!report.synthetic) return null;
  const rows = report.dataset.rows.toLocaleString('en-US');
  const { subject } = report;
  const text = subject
    ? `Prototype for ${subject.code} ${subject.name}. This model was trained on ${rows} computer-generated records of students taking ${subject.code}. Its scores show how well it learned those records, not how well it predicts real CTU students.`
    : `Prototype. This model was trained on ${rows} computer-generated student records. Its scores show how well it learned those records, not how well it predicts real CTU students.`;
  return el('p', { class: 'banner', text });
}

// The subject the model was trained for, and the grading the made-up students follow.
function subjectBlock({ subject }) {
  if (!subject) {
    return block(
      'Subject',
      el('p', {
        text: 'None. This model was trained before a subject was chosen, so its scores are not about one subject.',
      }),
    );
  }
  const parts = subject.gradingParts
    .map((p) => `${p.label} ${Math.round(p.weight * 100)}%`)
    .join(', ');
  return block(
    'Subject',
    el('p', { text: `${subject.code} ${subject.name} (${subject.type} subject)` }),
    el('p', { class: 'note', text: subject.status }),
    el('p', { text: `The made-up students' final grades follow this grading: ${parts}.` }),
    el('p', { class: 'note', text: 'Assumptions:' }),
    el(
      'ul',
      { class: 'plain-list' },
      subject.assumptions.map((text) => el('li', { text })),
    ),
  );
}

function data({ dataset, version, algorithm, trainedAt }) {
  return block(
    'Training data',
    el('p', {
      text: `${dataset.name}: ${dataset.rows.toLocaleString('en-US')} records after removing ${dataset.duplicatesRemoved} duplicates. ${dataset.trainRows.toLocaleString('en-US')} were used for training and ${dataset.testRows} were kept aside for testing.`,
    }),
    el('p', {
      class: 'note',
      text: `Model version ${version}, ${algorithm === 'RandomForest' ? 'Random Forest' : algorithm}, trained on ${new Date(trainedAt).toLocaleDateString('en-PH', { dateStyle: 'medium' })}. Our own code, running inside this server. No outside AI service.`,
    }),
  );
}

function datasetProfile({ profile, dataset, labels }) {
  if (!profile) return null;
  const pcts = computePercentages(profile, dataset, labels);
  const trainSeg = el('div', { class: 'split-seg split-seg--train' });
  trainSeg.style.flexGrow = String(pcts.split.trainRows);
  const testSeg = el('div', { class: 'split-seg split-seg--test' });
  testSeg.style.flexGrow = String(pcts.split.testRows);

  return block(
    'Dataset profile',
    el('h3', { class: 'subhead', text: 'Class balance across all records' }),
    el(
      'div',
      { class: 'profile-bars' },
      pcts.levels.flatMap(({ level, count, percent: share }) => [
        riskBadge(level),
        cssBar(share, LEVEL_FILL_CLASS[level]),
        el('span', {
          class: 'bar-value',
          text: `${share.toFixed(1)}% (${count.toLocaleString('en-US')})`,
        }),
      ]),
    ),
    el('h3', { class: 'subhead', text: 'Training and test split' }),
    el('div', { class: 'split-bar', 'aria-hidden': 'true' }, trainSeg, testSeg),
    el(
      'p',
      { class: 'note' },
      `${pcts.split.trainPercent.toFixed(1)}% training (${pcts.split.trainRows.toLocaleString('en-US')}) · ${pcts.split.testPercent.toFixed(1)}% testing (${pcts.split.testRows.toLocaleString('en-US')})`,
    ),
    el('h3', { class: 'subhead', text: 'Missing values and duplicates' }),
    el('div', { class: 'profile-bars' }, [
      el('span', { text: 'Blank midterms' }),
      cssBar(pcts.blankMidtermPercent),
      el('span', {
        class: 'bar-value',
        text:
          profile.blankMidterms !== undefined
            ? `${pcts.blankMidtermPercent.toFixed(1)}% (${profile.blankMidterms.toLocaleString('en-US')} of ${pcts.total.toLocaleString('en-US')})`
            : `${pcts.blankMidtermPercent.toFixed(1)}%`,
      }),
      el('span', { text: 'Duplicates removed' }),
      cssBar(pcts.duplicatePercent),
      el('span', {
        class: 'bar-value',
        text: `${pcts.duplicatePercent.toFixed(1)}% (${dataset.duplicatesRemoved.toLocaleString('en-US')} of ${(pcts.total + dataset.duplicatesRemoved).toLocaleString('en-US')})`,
      }),
    ]),
  );
}

function inputAverages({ profile, labels, features }) {
  if (!profile?.featuresByLevel) return null;
  const cols =
    features ??
    Object.keys(profile.featuresByLevel[labels[0]] ?? {}).map((name) => ({
      name,
      label: name,
      unit: '',
    }));
  const formatAvg = (stat, unit) =>
    !stat || stat.avg === null ? '—' : `${stat.avg.toFixed(2)}${unit}`;

  return block(
    'Input averages by risk level',
    el('p', {
      class: 'note',
      text: 'Mean of each raw input within each risk level (blank midterms omitted).',
    }),
    table(
      ['Input', ...labels],
      cols.map((f) =>
        row(
          f.label,
          ...labels.map((level) => formatAvg(profile.featuresByLevel[level]?.[f.name], f.unit)),
        ),
      ),
    ),
  );
}

function scores({ test, targets, baseline }, check) {
  const met = (t) => (t.met ? 'Met' : 'Not met');
  const atRiskMatches = check.perClass['At-Risk']?.matches.recall ?? true;
  return block(
    'Test results',
    table(
      ['Score', 'Our model', 'Target', 'Result', 'Simple baseline'],
      [
        row(
          'Macro F1',
          checkedScore(score(test.macroF1), check.macroF1Matches),
          targets.macroF1.target.toFixed(2),
          met(targets.macroF1),
          score(baseline.macroF1),
        ),
        row(
          'At-Risk students caught (recall)',
          checkedScore(pct1(targets.atRiskRecall.value), atRiskMatches),
          percent(targets.atRiskRecall.target),
          met(targets.atRiskRecall),
          pct1(baseline.atRiskRecall),
        ),
        row(
          'Accuracy',
          checkedScore(pct1(test.accuracy), check.accuracyMatches),
          'None',
          '',
          pct1(baseline.accuracy),
        ),
      ],
    ),
    el('p', { class: 'note', text: 'The baseline is a Logistic Regression on the same test set.' }),
  );
}

function comparison({ comparison: rows, dataset }) {
  if (!rows?.length) return null;
  const testShare = percent(dataset.testRows / dataset.rows);
  return block(
    'Algorithm comparison',
    el('p', {
      class: 'note',
      text: `Random Forest, Decision Tree and Logistic Regression on the same cross-validation folds and ${testShare} test set.`,
    }),
    table(
      ['Algorithm', 'CV macro F1', 'Test macro F1', 'Accuracy', 'At-Risk recall'],
      rows.map((r) =>
        row(
          r.algorithm,
          score(r.cvMacroF1),
          score(r.macroF1),
          pct1(r.accuracy),
          pct1(r.atRiskRecall),
        ),
      ),
    ),
  );
}

function perLevel({ test, labels }, check) {
  return block(
    'Results by risk level',
    table(
      ['Level', 'Precision', 'Recall', 'F1', 'Test records'],
      labels.map((level) => {
        const c = test.perClass[level];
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
            ' Self-check passed: accuracy, macro F1, precision, recall and F1 recomputed from the confusion matrix match the stored scores.',
          ]
        : [
            checkMark(false),
            ' Self-check warning: one or more recomputed scores differ from the stored values.',
          ],
    ),
  );
}

function confusion({ confusionMatrix, labels }) {
  return block(
    'Confusion matrix',
    el('p', {
      class: 'note',
      text: 'Each row is the true level. Each column is what the model said. Shaded cells are correct.',
    }),
    table(
      ['True level', ...labels],
      confusionMatrix.map((counts, i) =>
        el(
          'tr',
          {},
          el('th', { scope: 'row' }, riskBadge(labels[i])),
          counts.map((n, j) => el('td', { class: i === j ? 'hit' : undefined, text: String(n) })),
        ),
      ),
    ),
  );
}

function importance({ importance: inputs }) {
  const top = Math.max(...inputs.map((i) => i.importance));
  return block(
    'Most important inputs',
    el('p', {
      class: 'note',
      text: 'How much the test score drops when an input is shuffled. Near zero means the model hardly uses it.',
    }),
    el(
      'div',
      { class: 'importance' },
      inputs.flatMap((i) => [
        el('span', { text: i.label }),
        el('progress', { max: top, value: Math.max(i.importance, 0), 'aria-label': i.label }),
        el('span', { text: score(i.importance) }),
      ]),
    ),
  );
}

const limits = () =>
  block(
    'What we do not claim',
    el(
      'ul',
      { class: 'plain-list' },
      [
        'That these scores hold for real CTU students.',
        'That the reasons shown for a student are the causes of their grades.',
        'That a risk level is a grade or a final judgement. The adviser decides what to do.',
      ].map((text) => el('li', { text })),
    ),
  );

await initLayout();
try {
  const report = await api.get('/api/model/report');
  showSubject(report.subject, {
    none: 'Subject: none. This model was trained before a subject was chosen.',
  });
  const check = verifyMetrics(report.confusionMatrix, report.labels, report.test);
  box.replaceChildren(
    ...[
      banner(report),
      subjectBlock(report),
      data(report),
      datasetProfile(report),
      inputAverages(report),
      scores(report, check),
      comparison(report),
      perLevel(report, check),
      confusion(report),
      importance(report),
      limits(),
    ].filter(Boolean),
  );
} catch (error) {
  announce(error.message, { error: true });
}
