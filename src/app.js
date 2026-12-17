// Builds the Express app: security middleware, static assets, API, pages, errors.

import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { createPasswordService } from './auth/passwords.js';
import { createSessionMiddleware } from './auth/session.js';
import { apiNotFound, errorHandler } from './middleware/errors.js';
import { PUBLIC_DIR } from './paths.js';
import { createApiRouter } from './routes/api/index.js';
import { createPagesRouter } from './routes/pages.js';
import { createAuditService } from './services/audit.js';
import { createClassImportService } from './services/class-import.js';
import { createModelService } from './services/models.js';
import { createUsersService } from './services/users.js';

const ASSET_DIRS = ['css', 'js', 'img', 'fonts', 'vendor'];

// pool: the PostgreSQL pool (sessions, users, audit log). Only tests that never sign
// anyone in may leave it out.
export function createApp({
  modelInfo = () => null,
  isProduction = false,
  pool,
  sessionSecret,
  bcryptCost = 12,
  trustProxy = 1,
  loginRateLimit,
  changePasswordRateLimit,
  lookupRateLimit,
} = {}) {
  if (isProduction && (!pool || !sessionSecret)) {
    throw new Error('Production needs a database pool and a session secret.');
  }
  // Outside production a throwaway secret is fine; it only means a restart signs people out.
  const secret = sessionSecret ?? crypto.randomBytes(32).toString('hex');

  const users = createUsersService(pool);
  const audit = createAuditService(pool);
  const models = createModelService(pool);
  const classImport = createClassImportService({ pool, models, audit });
  const passwords = createPasswordService({ cost: bcryptCost });

  const app = express();
  app.disable('x-powered-by');
  // The host puts proxies in front of the app. Trusting exactly that many gives secure cookies
  // and the real client address; trusting more would let visitors pick their own address.
  app.set('trust proxy', trustProxy);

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
  // A class file is bigger than any other request, so the import and back-test routes get their own limit.
  app.use('/api/adviser/import', express.json({ limit: '1mb' }));
  app.use('/api/model/backtest', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));

  for (const dir of ASSET_DIRS) {
    app.use(`/${dir}`, express.static(path.join(PUBLIC_DIR, dir), { index: false }));
  }

  // After the static files, so images and CSS never touch the session store.
  app.use(createSessionMiddleware({ pool, secret, isProduction }));

  app.use(
    '/api',
    createApiRouter({
      modelInfo,
      pool,
      models,
      classImport,
      users,
      passwords,
      audit,
      isProduction,
      loginRateLimit,
      changePasswordRateLimit,
      lookupRateLimit,
    }),
  );
  app.use('/api', apiNotFound);
  app.use(createPagesRouter({ users }));
  app.use(errorHandler);

  return app;
}
