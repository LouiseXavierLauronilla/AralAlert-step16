// Who is signed in, and what they may open. Every check reads the user from the
// database again, so deactivating an account or changing a role works at once
// instead of when the session expires.

import { AppError } from '../middleware/errors.js';
import { destroySession } from './session.js';

// Returns the signed-in, active user, or null. A session that points at a
// missing or deactivated user is deleted.
export async function currentUser(req, users) {
  const id = req.session?.userId;
  if (!id) return null;
  const user = await users.findById(id);
  if (user?.isActive) return user;
  await destroySession(req);
  return null;
}

// allowPasswordChange is for the few routes a person with a temporary password
// may use: see who they are, change the password, sign out.
export function requireLogin(users, { allowPasswordChange = false } = {}) {
  return async (req, res, next) => {
    const user = await currentUser(req, users);
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    if (user.mustChangePassword && !allowPasswordChange) {
      throw new AppError(
        403,
        'PASSWORD_CHANGE_REQUIRED',
        'Choose a new password before you continue.',
      );
    }
    req.user = user;
    next();
  };
}

// Use after requireLogin.
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.'));
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'Your account cannot do this.'));
    }
    next();
  };
}
