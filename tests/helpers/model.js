// Puts the default model (the one the app uses, see src/paths.js) into the test database as the active model.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_MODEL_FILE, ROOT_DIR } from '../../src/paths.js';
import { storeModel } from '../../src/services/models.js';

let bundle;

// overrides: fields to change in the stored copy, such as { subject } to test a model that names one.
export async function insertActiveModel(pool, overrides = {}) {
  bundle ??= JSON.parse(await readFile(path.join(ROOT_DIR, DEFAULT_MODEL_FILE), 'utf8'));
  return storeModel(pool, { ...bundle, ...overrides });
}
