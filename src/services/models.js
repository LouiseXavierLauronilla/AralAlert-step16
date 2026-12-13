// Trained models live in the database (the free host wipes local files). This
// stores one, and loads the active one for scoring.

import { loadModel } from '../ml/predictor.js';

// Saves a model file's contents as a model version. Does nothing if that version
// number is already stored. The first model stored becomes the active one.
export async function storeModel(db, bundle, { activateIfNone = true } = {}) {
  const inserted = await db.query(
    `INSERT INTO model_versions (version, algorithm, params, metrics, feature_importance, confusion_matrix,
       dataset_name, dataset_checksum, n_rows, model_json, preprocess_json, is_active)
     SELECT $1::int, $2::text, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7::text, $8::text, $9::int,
            $10::jsonb, $11::jsonb, ($12::boolean AND NOT EXISTS (SELECT 1 FROM model_versions WHERE is_active))
     ON CONFLICT (version) DO NOTHING
     RETURNING id`,
    [
      bundle.version,
      bundle.algorithm,
      JSON.stringify(bundle.params),
      JSON.stringify(bundle.metrics),
      JSON.stringify(bundle.featureImportance),
      JSON.stringify(bundle.metrics.test.confusionMatrix),
      bundle.dataset.name,
      bundle.dataset.checksum,
      bundle.dataset.trainRows + bundle.dataset.testRows,
      JSON.stringify(bundle),
      JSON.stringify(bundle.preprocess),
      activateIfNone,
    ],
  );
  if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true };
  const { rows } = await db.query('SELECT id FROM model_versions WHERE version = $1', [
    bundle.version,
  ]);
  return { id: rows[0].id, created: false };
}

export function createModelService(pool) {
  const loaded = new Map(); // model id -> loaded model; a stored model never changes

  return {
    // { id, version, model } for the active model, or null if none is active.
    async getActive() {
      const { rows } = await pool.query('SELECT id, version FROM model_versions WHERE is_active');
      if (!rows[0]) return null;
      const { id, version } = rows[0];
      if (!loaded.has(id)) {
        const { rows: stored } = await pool.query(
          'SELECT model_json FROM model_versions WHERE id = $1',
          [id],
        );
        loaded.set(id, loadModel(stored[0].model_json));
      }
      return { id, version, model: loaded.get(id) };
    },
  };
}
