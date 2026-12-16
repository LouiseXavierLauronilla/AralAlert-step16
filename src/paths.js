import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

// The model the app, the seed, the predict command and the tests use. After training a new
// model, change this one line. A test fails if it is not the newest file in models/.
export const DEFAULT_MODEL_FILE = 'models/model-v2.json';
