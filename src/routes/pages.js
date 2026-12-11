// Page routes. HTML files are only sent through this table, never by
// express.static, so later phases can check login and role before sending a
// page (for example { path: '/admin/dashboard', file: 'admin/dashboard.html',
// roles: ['admin'] }).

import { Router } from 'express';
import { AppError } from '../middleware/errors.js';
import { PUBLIC_DIR } from '../paths.js';

const PAGES = [{ path: '/', file: 'index.html' }];

export function createPagesRouter() {
  const router = Router();

  for (const page of PAGES) {
    router.get(page.path, (req, res) => {
      res.sendFile(page.file, { root: PUBLIC_DIR });
    });
  }

  router.use((req, res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'Page not found.'));
  });

  return router;
}
