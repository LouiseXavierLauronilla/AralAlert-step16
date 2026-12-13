// CSRF protection. Each session has a random token; every POST, PUT, PATCH and
// DELETE must send it back in the X-CSRF-Token header. A page on another site
// can make the browser send our cookie, but it cannot read the token.

import crypto from 'node:crypto';
import { AppError } from '../middleware/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function newCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function ensureCsrfToken(req) {
  req.session.csrfToken ??= newCsrfToken();
  return req.session.csrfToken;
}

function sameToken(sent, expected) {
  // Hashing first gives both sides the same length, which timingSafeEqual needs.
  const digest = (value) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(sent), digest(expected));
}

export function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const sent = req.get('X-CSRF-Token');
  const expected = req.session?.csrfToken;
  if (!sent || !expected || !sameToken(sent, expected)) {
    return next(
      new AppError(403, 'CSRF_INVALID', 'The page is out of date. Reload it and try again.'),
    );
  }
  next();
}
