// Starts the HTTP server. Render runs this with `node src/server.js`.
// The AI model must load before the server starts; if it can't, we stop with a
// clear message instead of running without predictions ("fail loud").

import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { loadModelFromFile } from './ml/predictor.js';
import { startupMessage } from './startup-message.js';

const config = loadConfig();

if (!config.databaseUrl) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

let model;
try {
  model = await loadModelFromFile(config.modelPath);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const pool = createPool(config.databaseUrl);

const app = createApp({
  isProduction: config.isProduction,
  modelInfo: () => model.info,
  pool,
  sessionSecret: config.sessionSecret,
  bcryptCost: config.bcryptCost,
  trustProxy: config.trustProxy,
});

const server = app.listen(config.port, () => {
  const lines = startupMessage({
    port: config.port,
    modelVersion: model.version,
    isProduction: config.isProduction,
  });
  for (const line of lines) console.log(line);
});

// Render sends SIGTERM when it replaces the server; finish open requests, then close the database.
process.on('SIGTERM', () => {
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
});
