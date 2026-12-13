// Everything under /api/adviser is for advisers only. The login and role check
// sits here once. Each feature has its own file, so people can work in parallel.

import { Router } from 'express';
import { requireLogin, requireRole } from '../../../auth/guards.js';
import { createFollowupsRouter } from './followups.js';
import { createImportRouter } from './import.js';
import { createStudentsRouter } from './students.js';
import { createWorklistRouter } from './worklist.js';

export function createAdviserRouter(deps) {
  const router = Router();
  router.use(requireLogin(deps.users), requireRole('adviser'));
  router.use(createImportRouter(deps));
  router.use(createWorklistRouter(deps));
  router.use(createStudentsRouter(deps));
  router.use(createFollowupsRouter(deps));
  return router;
}
