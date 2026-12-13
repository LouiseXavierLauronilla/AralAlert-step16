// Puts the real model v1 into the test database as the active model.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR } from '../../src/paths.js';
import { storeModel } from '../../src/services/models.js';

let bundle;

export async function insertActiveModel(pool) {
  bundle ??= JSON.parse(await readFile(path.join(ROOT_DIR, 'models', 'model-v1.json'), 'utf8'));
  return storeModel(pool, bundle);
}
