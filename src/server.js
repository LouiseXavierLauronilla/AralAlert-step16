// Starts the HTTP server. Render runs this with `node src/server.js`.

import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = createApp({ isProduction: config.isProduction });

const server = app.listen(config.port, () => {
  console.log(`AralAlert listening on http://localhost:${config.port}`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
