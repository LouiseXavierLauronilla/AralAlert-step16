// Limits how many FAILED attempts one address may make in a window. Successful
// requests are not counted, so a busy school network behind one address can
// still sign in. The route calls markFailedAttempt(res) when a guess was wrong.

import { rateLimit } from 'express-rate-limit';
import { AppError } from './errors.js';

export function markFailedAttempt(res) {
  res.locals.failedAttempt = true;
}

export function failedAttemptLimiter({ limit = 5, windowMs = 60_000 } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (req, res) => res.statusCode !== 429 && !res.locals.failedAttempt,
    handler: (req, res, next) =>
      next(
        new AppError(
          429,
          'TOO_MANY_ATTEMPTS',
          'Too many failed attempts. Wait a minute, then try again.',
        ),
      ),
  });
}
