// Helpers for tests that run the whole Express app against the test database.

import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createPasswordService } from '../../src/auth/passwords.js';

export const TEST_COST = 4; // bcrypt's fastest setting; real cost is set by BCRYPT_COST
export const TEST_PASSWORD = 'correct horse battery';

const passwords = createPasswordService({ cost: TEST_COST });

export function createTestApp(pool, options = {}) {
  return createApp({
    pool,
    sessionSecret: 'test-session-secret-not-used-anywhere-else',
    bcryptCost: TEST_COST,
    modelInfo: () => ({ version: 1 }),
    ...options,
  });
}

export async function insertUser(
  pool,
  {
    email = `user${Math.random().toString(36).slice(2, 8)}@school.edu`,
    password = TEST_PASSWORD,
    role = 'adviser',
    fullName = 'Test User',
    isActive = true,
    mustChangePassword = false,
  } = {},
) {
  const hash = await passwords.hash(password);
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash, full_name, role, is_active, must_change_password)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [email, hash, fullName, role, isActive, mustChangePassword],
  );
  return { id: rows[0].id, email, password, role };
}

// A browser stand-in: keeps the session cookie and the CSRF token between requests.
export async function newClient(app, { ip } = {}) {
  const agent = request.agent(app);
  const withIp = (req) => (ip ? req.set('X-Forwarded-For', ip) : req);
  const client = {
    agent,
    csrf: null,
    get: (url) => withIp(agent.get(url)),
    post: (url, body) =>
      withIp(agent.post(url))
        .set('X-CSRF-Token', client.csrf ?? '')
        .send(body),
    patch: (url, body) =>
      withIp(agent.patch(url))
        .set('X-CSRF-Token', client.csrf ?? '')
        .send(body),
    put: (url, body) =>
      withIp(agent.put(url))
        .set('X-CSRF-Token', client.csrf ?? '')
        .send(body),
    delete: (url, body) => {
      const req = withIp(agent.delete(url)).set('X-CSRF-Token', client.csrf ?? '');
      return body === undefined ? req : req.send(body);
    },
    async refreshCsrf() {
      const res = await client.get('/api/csrf-token');
      client.csrf = res.body.csrfToken;
      return res;
    },
    // Keeps the new CSRF token the server hands back after a successful login.
    async login(email, password = TEST_PASSWORD) {
      const res = await client.post('/api/auth/login', { email, password });
      if (res.status === 200) client.csrf = res.body.csrfToken;
      return res;
    },
  };
  await client.refreshCsrf();
  return client;
}

export async function loggedInClient(app, user, options) {
  const client = await newClient(app, options);
  const res = await client.login(user.email, user.password);
  if (res.status !== 200) throw new Error(`Test login failed: ${res.status} ${res.text}`);
  return client;
}
