// Cross-check: how does our model, trained on synthetic students, do on real
// (anonymous) students from the public UCI Student Performance dataset?
// Used only for this comparison report, never for training.
//
// Get the data: download "Student Performance" from
// https://archive.ics.uci.edu/dataset/320/student+performance (CC BY 4.0;
// P. Cortez and A. Silva, 2008), unzip it, and put student-mat.csv in data/uci/.
//
// Mapping to our features:
//   prelim_grade, midterm_grade, final grade <- G1, G2, G3 (0-20 scale). Portugal
//     passes at 10/20 and we pass at 3.00, so 10 -> 3.00 and 20 -> 1.00 in a
//     straight line; below 10 is 5.00.
//   attendance_rate <- 100 - absences (assumes about 100 class sessions a year)
//   study_hours_week <- studytime band midpoints: <2 h, 2-5 h, 5-10 h, >10 h
//   quiz_avg, activity_avg, prev_gwa, participation <- not in UCI; filled with
//     our training medians, exactly as the model fills any blank.
//
// Usage: npm run validate-uci [-- --data data/uci/student-mat.csv --model models/model-v2.json]

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'csv-parse/sync';
import { FEATURE_NAMES, RISK_LEVELS, gradeToRisk } from '../src/ml/config.js';
import { decideClass, voteShares } from '../src/ml/forest.js';
import { rowsToMatrix, transform } from '../src/ml/preprocessing.js';
import { evaluate } from '../src/ml/trainer.js';
import { DEFAULT_MODEL_FILE } from '../src/paths.js';

const STUDY_HOURS = { 1: 1, 2: 3.5, 3: 7.5, 4: 12 };

export function uciGradeToPh(g) {
  if (g < 10) return 5;
  return Number((3 - ((g - 10) / 10) * 2).toFixed(2));
}

export function mapUciRecord(record) {
  return {
    attendance_rate: Math.max(0, Math.min(100, 100 - Number(record.absences))),
    study_hours_week: STUDY_HOURS[Number(record.studytime)],
    prelim_grade: uciGradeToPh(Number(record.G1)),
    midterm_grade: uciGradeToPh(Number(record.G2)),
    quiz_avg: null,
    activity_avg: null,
    prev_gwa: null,
    participation: null,
    risk_level: gradeToRisk(uciGradeToPh(Number(record.G3))),
  };
}

export function evaluateOnUci(bundle, records) {
  const mapped = records.map(mapUciRecord);
  const X = transform(rowsToMatrix(mapped, FEATURE_NAMES), bundle.preprocess);
  const threshold = bundle.decision?.atRiskThreshold ?? 0.5;
  const yPred = voteShares(bundle.forest, X).map((s) => decideClass(s, threshold));
  const yTrue = mapped.map((r) => RISK_LEVELS.indexOf(r.risk_level));
  const labelCounts = Object.fromEntries(
    RISK_LEVELS.map((level, c) => [level, yTrue.filter((y) => y === c).length]),
  );
  return { rows: mapped.length, labelCounts, ...evaluate(yTrue, yPred) };
}

function formatUciReport(result, dataFile, modelFile) {
  const lines = [
    `UCI cross-check of ${modelFile} on ${dataFile} (${result.rows} students)`,
    `True risk levels after mapping: ${RISK_LEVELS.map((l) => `${l} ${result.labelCounts[l]}`).join(', ')}`,
    `Accuracy ${(result.accuracy * 100).toFixed(1)}%, macro F1 ${result.macroF1.toFixed(3)}`,
    ...RISK_LEVELS.map((l) => {
      const c = result.perClass[l];
      return `  ${l.padEnd(10)} precision ${c.precision.toFixed(3)}  recall ${c.recall.toFixed(3)}  F1 ${c.f1.toFixed(3)}`;
    }),
    'Confusion matrix (rows are the true level):',
    ...result.confusionMatrix.map((row, i) => `  ${RISK_LEVELS[i].padEnd(10)} ${row.join('  ')}`),
    '',
    'Four of our eight features are not in UCI and were filled with medians, and',
    'the grade mapping is an approximation, so expect lower scores than on our test set.',
  ];
  return lines.join('\n') + '\n';
}

function main() {
  const { values } = parseArgs({
    options: {
      data: { type: 'string', default: 'data/uci/student-mat.csv' },
      model: { type: 'string', default: DEFAULT_MODEL_FILE },
      out: { type: 'string', default: 'models/uci-crosscheck.txt' },
    },
  });
  if (!existsSync(values.data)) {
    console.error(
      `${values.data} not found. Download "Student Performance" from ` +
        'https://archive.ics.uci.edu/dataset/320/student+performance and put student-mat.csv in data/uci/.',
    );
    process.exit(1);
  }
  const records = parse(readFileSync(values.data, 'utf8'), {
    columns: true,
    delimiter: ';',
    skip_empty_lines: true,
  });
  const bundle = JSON.parse(readFileSync(values.model, 'utf8'));
  const report = formatUciReport(evaluateOnUci(bundle, records), values.data, values.model);
  writeFileSync(values.out, report);
  console.log(report);
  console.log(`Saved ${values.out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
