// Two limiters.
//
// failedAttemptLimiter limits how many FAILED attempts one address may make in a
// window. Successful requests are not counted, so a busy school network behind one
// address can still sign in. The route calls markFailedAttempt(res) when a guess was wrong.
//
// requestLimiter counts EVERY request from one signed-in person, right or wrong. It is for
// a lookup where correct answers are the problem too: stepping through 2024-0001,
// 2024-0002 and so on would succeed every time and read a name each time.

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

// Use after requireLogin: requests are counted per signed-in person (req.user.id), not per
// address, so two admins behind one school router do not share a count.
export function requestLimiter({
  limit = 20,
  windowMs = 60_000,
  code = 'TOO_MANY_REQUESTS',
  message = 'Too many requests. Wait a minute, then try again.',
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user.id),
    handler: (req, res, next) => next(new AppError(429, code, message)),
  });
}
