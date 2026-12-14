// Everything under /api/admin is for administrators only. The login and role
// check sits here once, in front of every admin route.

import { Router } from 'express';
import { requireLogin, requireRole } from '../../../auth/guards.js';
import { createOverviewRouter } from './overview.js';
import { createAdminUsersRouter } from './users.js';

export function createAdminRouter({ pool, users, passwords, audit, lookupRateLimit }) {
  const router = Router();
  router.use(requireLogin(users), requireRole('admin'));
  router.use(createOverviewRouter({ pool }));
  router.use(createAdminUsersRouter({ pool, users, passwords, audit, lookupRateLimit }));
  return router;
}
