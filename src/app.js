// Builds the Express app: security middleware, static assets, API, pages, errors.

import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { apiNotFound, errorHandler } from './middleware/errors.js';
import { PUBLIC_DIR } from './paths.js';
import { createApiRouter } from './routes/api/index.js';
import { createPagesRouter } from './routes/pages.js';

const ASSET_DIRS = ['css', 'js', 'img', 'fonts', 'vendor'];

export function createApp({ modelInfo = () => null, isProduction = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Render puts a proxy in front of the app; needed for secure cookies later.
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: isProduction ? [] : null,
        },
      },
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  for (const dir of ASSET_DIRS) {
    app.use(`/${dir}`, express.static(path.join(PUBLIC_DIR, dir), { index: false }));
  }

  app.use('/api', createApiRouter({ modelInfo }));
  app.use('/api', apiNotFound);
  app.use(createPagesRouter());
  app.use(errorHandler);

  return app;
}
