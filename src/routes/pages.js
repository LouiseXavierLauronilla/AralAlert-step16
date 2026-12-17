// Page routes. HTML files are only sent through this table, never by
// express.static, so the login and role are checked before a page is sent.
//
// A page is one of:
//   public                    anyone (no flag)
//   guestOnly: true           only people who are not signed in (the landing page and the
//                             login page); anyone signed in is sent to their own home page
//   signedIn: true            any signed-in user
//   roles: ['admin', ...]     signed-in users with one of these roles
// allowPasswordChange lets someone with a temporary password open the page.

import { Router } from 'express';
import { currentUser } from '../auth/guards.js';
import { CHANGE_PASSWORD_PAGE, landingFor } from '../auth/roles.js';
import { AppError } from '../middleware/errors.js';
import { PUBLIC_DIR } from '../paths.js';

export const PAGES = [
  { path: '/', file: 'index.html', guestOnly: true },
  { path: '/login', file: 'login.html', guestOnly: true },
  {
    path: '/change-password',
    file: 'change-password.html',
    signedIn: true,
    allowPasswordChange: true,
  },
  { path: '/admin/dashboard', file: 'admin/dashboard.html', roles: ['admin'] },
  { path: '/admin/users', file: 'admin/users.html', roles: ['admin'] },
  { path: '/adviser/dashboard', file: 'adviser/dashboard.html', roles: ['adviser'] },
  { path: '/adviser/import', file: 'adviser/import.html', roles: ['adviser'] },
  { path: '/adviser/students/:id', file: 'adviser/student.html', roles: ['adviser'] },
  { path: '/model-report', file: 'model-report.html', roles: ['admin', 'adviser'] },
  { path: '/backtest', file: 'backtest.html', roles: ['admin', 'adviser'] },
  { path: '/student/status', file: 'student/status.html', roles: ['student'] },
];

function createPageHandler(page, users) {
  const checksLogin = page.guestOnly || page.signedIn || page.roles;

  return async (req, res) => {
    const send = () => res.sendFile(page.file, { root: PUBLIC_DIR });
    if (!checksLogin) return send();

    // Answers depend on who is signed in, so the browser must not keep them.
    res.set('Cache-Control', 'no-store');
    const user = await currentUser(req, users);

    if (page.guestOnly) {
      return user ? res.redirect(landingFor(user)) : send();
    }
    if (!user) return res.redirect(`/login?next=${encodeURIComponent(req.path)}`);
    if (user.mustChangePassword && !page.allowPasswordChange) {
      return res.redirect(CHANGE_PASSWORD_PAGE);
    }
    if (page.roles && !page.roles.includes(user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Your account cannot open this page.');
    }
    send();
  };
}

export function createPagesRouter({ users }) {
  const router = Router();

  for (const page of PAGES) {
    router.get(page.path, createPageHandler(page, users));
  }

  router.use((req, res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'Page not found.'));
  });

  return router;
}
