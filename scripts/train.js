// Trains the AralAlert model from a CSV, prints the report, and saves the model.
//
// Usage:
//   npm run train
//   node scripts/train.js --data data/synthetic-v1.csv --out models/model-v1.json --version 1
//   node scripts/train.js --reuse models/model-v1.json   (skip the grid search, reuse its settings)

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'csv-parse/sync';
import { RISK_LEVELS } from '../src/ml/config.js';
import { trainModel } from '../src/ml/trainer.js';
import { validateTrainingRecords } from '../src/ml/training-data.js';

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const num = (x) => x.toFixed(3);
const pad = (text, width) => String(text).padEnd(width);
const padLeft = (text, width) => String(text).padStart(width);
const describe = (p) =>
  `nEstimators=${p.nEstimators} maxFeatures=${p.maxFeatures} maxDepth=${p.maxDepth}`;

function scoreTable(result) {
  const lines = [
    `  ${pad('Risk level', 12)}${padLeft('Precision', 10)}${padLeft('Recall', 9)}${padLeft('F1', 8)}${padLeft('Rows', 7)}`,
  ];
  for (const level of RISK_LEVELS) {
    const c = result.perClass[level];
    lines.push(
      `  ${pad(level, 12)}${padLeft(num(c.precision), 10)}${padLeft(num(c.recall), 9)}${padLeft(num(c.f1), 8)}${padLeft(c.support, 7)}`,
    );
  }
  lines.push(`  Accuracy ${pct(result.accuracy)}, macro F1 ${num(result.macroF1)}`);
  return lines;
}

function confusionTable(matrix) {
  const short = RISK_LEVELS.map((l) => l.slice(0, 8));
  const lines = [`  ${pad('true \\ predicted', 18)}${short.map((s) => padLeft(s, 10)).join('')}`];
  matrix.forEach((row, i) => {
    lines.push(`  ${pad(RISK_LEVELS[i], 18)}${row.map((v) => padLeft(v, 10)).join('')}`);
  });
  return lines;
}

export function formatReport(bundle) {
  const { dataset, metrics, targets } = bundle;
  const baseline = metrics.baseline;
  const lines = [
    `AralAlert model v${bundle.version} (${bundle.algorithm}), trained ${bundle.trainedAt}`,
    `Dataset: ${dataset.name}, ${dataset.rowsRead} rows read, ${dataset.duplicatesRemoved} duplicates removed, ${dataset.trainRows} train / ${dataset.testRows} test`,
    '',
  ];

  if (bundle.gridSearch.length > 0) {
    lines.push(
      `Grid search (${metrics.cv.folds.length}-fold stratified cross-validation, macro F1):`,
    );
    for (const g of [...bundle.gridSearch].sort((a, b) => b.cvMacroF1 - a.cvMacroF1)) {
      lines.push(`  ${pad(describe(g.params), 50)} ${num(g.cvMacroF1)} ± ${num(g.cvStd)}`);
    }
  } else {
    lines.push('Grid search skipped: reused the settings from an earlier model.');
  }
  lines.push(
    `Chosen: ${describe(bundle.params)} (cross-validation macro F1 ${num(metrics.cv.macroF1)} ± ${num(metrics.cv.std)})`,
    `At-Risk threshold: ${bundle.decision.atRiskThreshold} (flag At-Risk when at least this share of trees vote At-Risk; chosen on cross-validation)`,
    ...bundle.decision.tuning.map(
      (t) =>
        `  ${t.threshold.toFixed(2)}: At-Risk recall ${num(t.atRiskRecall)}, macro F1 ${num(t.macroF1)}${t.threshold === bundle.decision.atRiskThreshold ? '  <- chosen' : ''}`,
    ),
    '',
    'Random Forest on the 20% test set:',
    ...scoreTable(metrics.test),
    '',
    'Confusion matrix (rows are the true level):',
    ...confusionTable(metrics.test.confusionMatrix),
    '',
    `Logistic Regression baseline on the same test set (At-Risk threshold ${baseline.decision.atRiskThreshold}, tuned the same way):`,
    ...scoreTable(baseline.test),
    `  Cross-validation macro F1 ${num(baseline.cv.macroF1)} ± ${num(baseline.cv.std)}`,
    '',
    'Feature importance (drop in macro F1 when the feature is shuffled):',
    ...bundle.featureImportance.map(
      (f) => `  ${pad(f.feature, 18)} ${padLeft(num(f.importance), 7)} ± ${num(f.std)}`,
    ),
    '',
    'Quality targets:',
    `  Macro F1 >= 0.80: ${targets.macroF1.met ? 'met' : 'NOT met'} (${num(targets.macroF1.value)})`,
    `  At-Risk recall >= 0.85: ${targets.atRiskRecall.met ? 'met' : 'NOT met'} (${num(targets.atRiskRecall.value)})`,
    `  Beats the baseline: ${targets.beatsBaseline.met ? 'yes' : 'no'} (macro F1 difference ${num(targets.beatsBaseline.value)})`,
  );
  return lines.join('\n') + '\n';
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function main() {
  const { values } = parseArgs({
    options: {
      data: { type: 'string', default: 'data/synthetic-v1.csv' },
      out: { type: 'string', default: 'models/model-v1.json' },
      version: { type: 'string', default: '1' },
      seed: { type: 'string', default: '2026' },
      reuse: { type: 'string' },
    },
  });

  const text = readFileSync(values.data, 'utf8');
  const records = parse(text, { columns: true, skip_empty_lines: true, trim: true });
  const { rows, errors, missingColumns } = validateTrainingRecords(records);
  if (missingColumns.length > 0) fail(`Missing columns: ${missingColumns.join(', ')}`);
  if (errors.length > 0) {
    const shown = errors.slice(0, 10).map((e) => `  line ${e.line}, ${e.column}: ${e.message}`);
    fail(`${errors.length} problems in ${values.data}:\n${shown.join('\n')}`);
  }

  const bestParams = values.reuse ? JSON.parse(readFileSync(values.reuse, 'utf8')).params : null;
  const started = Date.now();
  const bundle = trainModel(rows, {
    version: Number(values.version),
    seed: Number(values.seed),
    bestParams,
    datasetName: path.basename(values.data),
    datasetChecksum: createHash('sha256').update(text).digest('hex'),
    onProgress: ({ step, current, total, params }) => {
      const detail = params ? ` ${current}/${total}: ${describe(params)}` : '';
      process.stderr.write(`  ${step}${detail}\n`);
    },
  });

  const report = formatReport(bundle);
  writeFileSync(values.out, JSON.stringify(bundle));
  writeFileSync(values.out.replace(/\.json$/, '.report.txt'), report);
  console.log(`\n${report}`);
  console.log(`Saved ${values.out} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
