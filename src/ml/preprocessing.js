// Cleaning steps for the model's input. The parameters are learned from the
// training rows only ("fit"), saved inside the model file, and then applied the
// same way to every new student ("transform"), so a prediction sees exactly
// what training saw.
//
// Order for each value: fill a blank with the column median, cap it at the IQR
// limits, then standardize it (subtract the mean, divide by the standard deviation).

const isMissing = (v) => v === null || v === undefined || Number.isNaN(v);

export function median(values) {
  const sorted = values.filter((v) => !isMissing(v)).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Linear interpolation between sorted values (the same method as numpy's default).
export function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (pos - lower);
}

// Removes rows that repeat an earlier row in every listed column.
export function removeDuplicates(rows, columns) {
  const seen = new Set();
  const kept = [];
  for (const row of rows) {
    const key = JSON.stringify(columns.map((c) => row[c] ?? null));
    if (!seen.has(key)) {
      seen.add(key);
      kept.push(row);
    }
  }
  return { rows: kept, removed: rows.length - kept.length };
}

// Turns objects (from a CSV or a form) into arrays of numbers; blanks become null.
export function rowsToMatrix(rows, featureNames) {
  return rows.map((row) =>
    featureNames.map((name) => {
      const v = row[name];
      return v === '' || isMissing(v) ? null : Number(v);
    }),
  );
}

const column = (X, j) => X.map((row) => row[j]);

function fillAndCap(value, j, params) {
  const filled = isMissing(value) ? params.medians[j] : value;
  return Math.min(params.upper[j], Math.max(params.lower[j], filled));
}

export function fitPreprocessor(X) {
  const nFeatures = X[0].length;
  const params = { medians: [], lower: [], upper: [], means: [], stds: [] };

  for (let j = 0; j < nFeatures; j++) {
    const present = column(X, j)
      .filter((v) => !isMissing(v))
      .sort((a, b) => a - b);
    const q1 = quantile(present, 0.25);
    const q3 = quantile(present, 0.75);
    const iqr = q3 - q1;
    params.medians.push(median(present));
    params.lower.push(q1 - 1.5 * iqr);
    params.upper.push(q3 + 1.5 * iqr);
  }

  for (let j = 0; j < nFeatures; j++) {
    const values = column(X, j).map((v) => fillAndCap(v, j, params));
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
    params.means.push(mean);
    params.stds.push(Math.sqrt(variance) || 1);
  }

  return params;
}

export function transform(X, params) {
  return X.map((row) =>
    row.map((value, j) => (fillAndCap(value, j, params) - params.means[j]) / params.stds[j]),
  );
}
