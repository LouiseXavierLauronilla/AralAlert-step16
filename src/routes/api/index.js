import { Router } from 'express';
import { csrfProtection, ensureCsrfToken } from '../../auth/csrf.js';
import { createAdminRouter } from './admin/index.js';
import { createAuthRouter } from './auth.js';

// modelInfo() returns { version } for the active model, or null if none is loaded.
export function createApiRouter({ modelInfo, ...auth }) {
  const router = Router();

  // Never touches the database, so UptimeRobot pings don't wake Neon.
  router.get('/health', (req, res) => {
    res.json({ status: 'ok', modelVersion: modelInfo()?.version ?? null });
  });

  router.use(csrfProtection);

  router.get('/csrf-token', (req, res) => {
    res.json({ csrfToken: ensureCsrfToken(req) });
  });

  router.use(createAuthRouter(auth));
  router.use('/admin', createAdminRouter(auth));

  return router;
}
