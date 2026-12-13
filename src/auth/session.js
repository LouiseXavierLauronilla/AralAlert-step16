// Login sessions: a signed cookie holds only a random id; the data (who is
// signed in, the CSRF token) lives in the "session" table in PostgreSQL, so it
// survives restarts of the free Render server.

import connectPgSimple from 'connect-pg-simple';
import session from 'express-session';

export const SESSION_COOKIE = 'aralalert.sid';
export const SESSION_MAX_AGE_MS = 30 * 60 * 1000; // idle time before sign-out

export function sessionCookieOptions({ isProduction }) {
  return { httpOnly: true, sameSite: 'lax', secure: isProduction, path: '/' };
}

// Without a pool (only in tests that never sign anyone in) the default
// in-memory store is used. Production always has a pool.
export function createSessionMiddleware({ pool, secret, isProduction }) {
  let store;
  if (pool) {
    const PgStore = connectPgSimple(session);
    // Expired rows are removed at sign-in instead of by a timer, so an idle
    // server does not wake the sleeping Neon database.
    store = new PgStore({ pool, tableName: 'session', pruneSessionInterval: false });
  }

  return session({
    name: SESSION_COOKIE,
    secret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true, // every request pushes the 30 minutes forward
    cookie: { ...sessionCookieOptions({ isProduction }), maxAge: SESSION_MAX_AGE_MS },
  });
}

// express-session reports back through callbacks; these make them awaitable.
const callback = (resolve, reject) => (err) => (err ? reject(err) : resolve());

export const regenerateSession = (req) =>
  new Promise((resolve, reject) => req.session.regenerate(callback(resolve, reject)));
export const saveSession = (req) =>
  new Promise((resolve, reject) => req.session.save(callback(resolve, reject)));
export const destroySession = (req) =>
  new Promise((resolve, reject) => req.session.destroy(callback(resolve, reject)));
