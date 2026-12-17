// Back-test: "How would the model have done on a past class?"
//
// Takes the rows of a past class (the eight inputs plus the grade each student really
// got), scores them with the model, and compares what the model said with what
// happened. It is all calculated in memory. Nothing about the students is saved.
//
// The real final grade becomes a risk level with the same table the model was trained
// on (gradeToRisk). The scores are worked out the same way as the Model report's, so
// the two pages can be read side by side.

import { RISK_LEVELS, gradeToRisk } from '../ml/config.js';
import { classReport, confusionMatrix } from '../ml/metrics.js';

const SMALL_CLASS = 30;
const FEW_AT_RISK = 10;

const sum = (list) => list.reduce((total, n) => total + n, 0);

function warningsFor({ rows, actualCounts, atRiskTotal, blankMidterms }) {
  const warnings = [];
  if (rows < SMALL_CLASS) {
    warnings.push(
      `Only ${rows} students. Scores from a small class can swing a lot, so read them as a rough guide.`,
    );
  }
  if (atRiskTotal === 0) {
    warnings.push('No student in this file ended At-Risk, so At-Risk recall cannot be calculated.');
  } else if (atRiskTotal < FEW_AT_RISK) {
    const each = (100 / atRiskTotal).toFixed(0);
    warnings.push(
      `Only ${atRiskTotal} students ended At-Risk, so each one moves At-Risk recall by ${each} points.`,
    );
  }
  const missing = RISK_LEVELS.filter((level) => level !== 'At-Risk' && actualCounts[level] === 0);
  if (missing.length > 0) {
    warnings.push(
      `No student in this file ended ${missing.join(' or ')}. Macro F1 averages all four levels, so it is lower than it would be for a file that has them.`,
    );
  }
  if (blankMidterms > 0) {
    warnings.push(
      `${blankMidterms} ${blankMidterms === 1 ? 'student has' : 'students have'} no midterm grade, so the model scored them with less certainty.`,
    );
  }
  return warnings;
}

// rows: [{ record, finalGrade }] already checked by parseBacktestCsv.
export function runBacktest(model, rows) {
  const yTrue = rows.map((row) => RISK_LEVELS.indexOf(gradeToRisk(row.finalGrade)));
  const yPred = rows.map((row) => RISK_LEVELS.indexOf(model.predict(row.record).riskLevel));
  const nClasses = RISK_LEVELS.length;

  const matrix = confusionMatrix(yTrue, yPred, nClasses);
  const report = classReport(yTrue, yPred, nClasses);
  const accuracy = yTrue.filter((y, i) => y === yPred[i]).length / rows.length;
  const macroF1 = sum(report.map((c) => c.f1)) / nClasses;

  const actualCounts = Object.fromEntries(
    RISK_LEVELS.map((level, c) => [level, report[c].support]),
  );
  const atRiskIndex = RISK_LEVELS.indexOf('At-Risk');
  const atRiskTotal = report[atRiskIndex].support;
  const blankMidterms = rows.filter((row) => row.record.midterm_grade === null).length;

  const modelTest = model.bundle.metrics?.test;
  return {
    modelVersion: model.version,
    rows: rows.length,
    labels: RISK_LEVELS,
    confusionMatrix: matrix,
    accuracy,
    macroF1,
    perClass: Object.fromEntries(
      RISK_LEVELS.map((level, c) => [
        level,
        {
          precision: report[c].precision,
          recall: report[c].recall,
          f1: report[c].f1,
          support: report[c].support,
        },
      ]),
    ),
    atRisk: {
      total: atRiskTotal,
      caught: matrix[atRiskIndex][atRiskIndex],
      // Not a number when nobody in the file ended At-Risk: 0 would read as "caught none".
      recall: atRiskTotal === 0 ? null : report[atRiskIndex].recall,
    },
    // Right this often if the model always said the level most students ended in.
    majorityAccuracy: Math.max(...Object.values(actualCounts)) / rows.length,
    blankMidterms,
    // What the model scored on its own made-up test set, to read the back-test against.
    modelTest: modelTest
      ? {
          accuracy: modelTest.accuracy,
          macroF1: modelTest.macroF1,
          atRiskRecall: modelTest.perClass?.['At-Risk']?.recall ?? null,
        }
      : null,
    warnings: warningsFor({ rows: rows.length, actualCounts, atRiskTotal, blankMidterms }),
  };
}
