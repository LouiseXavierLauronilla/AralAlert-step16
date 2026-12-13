// Everything under /api/admin is for administrators only. The login and role
// check sits here once, in front of every admin route.

import { Router } from 'express';
import { requireLogin, requireRole } from '../../../auth/guards.js';
import { createAdminUsersRouter } from './users.js';

export function createAdminRouter({ users, passwords, audit }) {
  const router = Router();
  router.use(requireLogin(users), requireRole('admin'));
  router.use(createAdminUsersRouter({ users, passwords, audit }));
  return router;
}
