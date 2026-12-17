import { Router } from 'express';
import { csrfProtection, ensureCsrfToken } from '../../auth/csrf.js';
import { requireLogin, requireRole } from '../../auth/guards.js';
import { createAdminRouter } from './admin/index.js';
import { createAdviserRouter } from './adviser/index.js';
import { createAuthRouter } from './auth.js';
import { createBacktestRouter } from './backtest.js';
import { createModelReportRouter } from './model-report.js';
import { createStudentRouter } from './student/index.js';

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
  router.use('/adviser', createAdviserRouter(auth));
  router.use('/student', createStudentRouter(auth));
  router.use(
    '/model',
    requireLogin(auth.users),
    requireRole('admin', 'adviser'),
    createModelReportRouter(auth),
    createBacktestRouter(auth),
  );

  return router;
}
