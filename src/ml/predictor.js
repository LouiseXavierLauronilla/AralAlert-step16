// Loads a trained model bundle and turns one student's term record into a
// risk level with a probability for each level. Runs entirely inside our server.

import { readFile } from 'node:fs/promises';
import { FEATURES, FEATURE_NAMES, RISK_LEVELS } from './config.js';
import { decideClass, voteShares } from './forest.js';
import { transform } from './preprocessing.js';

const sameList = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

function checkBundle(bundle) {
  if (bundle?.format !== 'aralalert-model') {
    throw new Error('This file is not an AralAlert model.');
  }
  if (!sameList(bundle.features, FEATURE_NAMES)) {
    throw new Error(`The model's features do not match: expected ${FEATURE_NAMES.join(', ')}.`);
  }
  if (!sameList(bundle.labels, RISK_LEVELS)) {
    throw new Error(`The model's risk levels do not match: expected ${RISK_LEVELS.join(', ')}.`);
  }
  if (!Array.isArray(bundle.forest?.trees) || bundle.forest.trees.length === 0) {
    throw new Error('The model has no trees.');
  }
}

function toInputRow(record) {
  const imputedFields = [];
  const row = FEATURES.map((feature) => {
    const raw = record[feature.name];
    if (raw === null || raw === undefined || raw === '') {
      if (!feature.optional) throw new Error(`Missing value for ${feature.name}.`);
      imputedFields.push(feature.name);
      return null;
    }
    const value = typeof raw === 'string' ? Number(raw.trim()) : raw;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`${feature.name} must be a number.`);
    }
    if (value < feature.min || value > feature.max) {
      throw new Error(`${feature.name} must be from ${feature.min} to ${feature.max}.`);
    }
    if (feature.integer && !Number.isInteger(value)) {
      throw new Error(`${feature.name} must be a whole number.`);
    }
    return value;
  });
  return { row, imputedFields };
}

export function loadModel(bundle) {
  checkBundle(bundle);
  const { version, forest, preprocess } = bundle;
  const atRiskThreshold = bundle.decision?.atRiskThreshold ?? 0.5;

  function predict(record) {
    const { row, imputedFields } = toInputRow(record);
    const [shares] = voteShares(forest, transform([row], preprocess));
    return {
      riskLevel: RISK_LEVELS[decideClass(shares, atRiskThreshold)],
      probabilities: Object.fromEntries(RISK_LEVELS.map((level, c) => [level, shares[c]])),
      imputedFields,
      lowConfidence: imputedFields.length > 0,
      modelVersion: version,
    };
  }

  return {
    version,
    info: {
      version,
      algorithm: bundle.algorithm,
      trainedAt: bundle.trainedAt,
      atRiskThreshold,
      testMacroF1: bundle.metrics?.test?.macroF1 ?? null,
    },
    bundle,
    predict,
  };
}

export async function loadModelFromFile(file) {
  try {
    return loadModel(JSON.parse(await readFile(file, 'utf8')));
  } catch (err) {
    throw new Error(`Cannot load the AI model from ${file}: ${err.message}`, { cause: err });
  }
}
