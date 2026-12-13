// Sign in, sign out, change password, and "who am I".

import { Router } from 'express';
import { z } from 'zod';
import { newCsrfToken } from '../../auth/csrf.js';
import { requireLogin } from '../../auth/guards.js';
import { checkPasswordRules } from '../../auth/passwords.js';
import { landingFor } from '../../auth/roles.js';
import {
  SESSION_COOKIE,
  destroySession,
  regenerateSession,
  saveSession,
  sessionCookieOptions,
} from '../../auth/session.js';
import { AppError } from '../../middleware/errors.js';
import { failedAttemptLimiter, markFailedAttempt } from '../../middleware/rate-limit.js';
import { parseBody } from '../../middleware/validate.js';
import { toPublicUser } from '../../services/users.js';

const loginSchema = z.object({
  email: z.string({ error: 'Enter your email.' }).trim().min(1, 'Enter your email.').max(254),
  password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.').max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z
    .string({ error: 'Enter your current password.' })
    .min(1, 'Enter your current password.')
    .max(200),
  newPassword: z.string({ error: 'Enter a new password.' }).max(200, 'This password is too long.'),
});

export function createAuthRouter({
  users,
  passwords,
  audit,
  isProduction,
  loginRateLimit,
  changePasswordRateLimit,
}) {
  const router = Router();
  const loginLimiter = failedAttemptLimiter(loginRateLimit);
  const changePasswordLimiter = failedAttemptLimiter(changePasswordRateLimit);
  const allowTemporaryPassword = requireLogin(users, { allowPasswordChange: true });

  // A new session id (and CSRF token) every time the level of trust changes.
  async function startSession(req, user) {
    await regenerateSession(req);
    req.session.userId = user.id;
    req.session.csrfToken = newCsrfToken();
    await saveSession(req);
  }

  router.post('/auth/login', loginLimiter, async (req, res) => {
    const { email, password } = parseBody(loginSchema, req.body);

    const user = await users.findByEmail(email);
    // Unknown emails are checked against a dummy hash so the reply is as slow as for real accounts.
    const passwordOk = await passwords.verify(
      password,
      user ? user.passwordHash : await passwords.dummyHash(),
    );
    let reason = null;
    if (!user) reason = 'unknown_email';
    else if (!passwordOk) reason = 'bad_password';
    else if (!user.isActive) reason = 'inactive';

    if (reason) {
      markFailedAttempt(res);
      // The reason goes to the audit log only; the person always sees the same message.
      await audit.record({
        userId: user?.id ?? null,
        action: 'login_failed',
        details: { reason },
        ip: req.ip,
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }

    await users.pruneExpiredSessions();
    await startSession(req, user);
    await users.recordLogin(user.id);
    await audit.record({ userId: user.id, action: 'login', ip: req.ip });
    res.json({
      user: toPublicUser(user),
      home: landingFor(user),
      csrfToken: req.session.csrfToken,
    });
  });

  router.post('/auth/logout', async (req, res) => {
    const userId = req.session?.userId;
    if (userId) await audit.record({ userId, action: 'logout', ip: req.ip });
    await destroySession(req);
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions({ isProduction }));
    res.status(204).end();
  });

  router.post(
    '/auth/change-password',
    allowTemporaryPassword,
    changePasswordLimiter,
    async (req, res) => {
      const { currentPassword, newPassword } = parseBody(changePasswordSchema, req.body);
      const user = req.user;

      if (!(await passwords.verify(currentPassword, user.passwordHash))) {
        markFailedAttempt(res);
        throw new AppError(400, 'VALIDATION', 'Check the fields marked below.', {
          currentPassword: 'Your current password is incorrect.',
        });
      }
      const problem =
        checkPasswordRules(newPassword, { email: user.email }) ??
        (newPassword === currentPassword
          ? 'Choose a password that is different from the current one.'
          : null);
      if (problem) {
        throw new AppError(400, 'VALIDATION', 'Check the fields marked below.', {
          newPassword: problem,
        });
      }

      await users.setPassword(user.id, await passwords.hash(newPassword));
      await users.revokeSessions(user.id); // every other device is signed out
      await startSession(req, user);
      await audit.record({ userId: user.id, action: 'password_change', ip: req.ip });

      const updated = { ...user, mustChangePassword: false };
      res.json({
        user: toPublicUser(updated),
        home: landingFor(updated),
        csrfToken: req.session.csrfToken,
      });
    },
  );

  router.get('/me', allowTemporaryPassword, (req, res) => {
    res.json({ user: toPublicUser(req.user) });
  });

  return router;
}
