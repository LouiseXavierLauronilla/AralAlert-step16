// Starts the HTTP server. Render runs this with `node src/server.js`.
// The AI model must load before the server starts; if it can't, we stop with a
// clear message instead of running without predictions ("fail loud").

import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { loadModelFromFile } from './ml/predictor.js';

const config = loadConfig();

let model;
try {
  model = await loadModelFromFile(config.modelPath);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = createApp({ isProduction: config.isProduction, modelInfo: () => model.info });

const server = app.listen(config.port, () => {
  console.log(`AralAlert listening on http://localhost:${config.port} (model v${model.version})`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
