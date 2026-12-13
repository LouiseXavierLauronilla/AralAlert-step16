import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { requireLogin, requireRole } from '../../src/auth/guards.js';
import { createSessionMiddleware } from '../../src/auth/session.js';
import { errorHandler } from '../../src/middleware/errors.js';
import { createUsersService } from '../../src/services/users.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { insertUser } from '../helpers/app.js';

// A small app that has only the session and the guards, with one route behind each.
function createProbeApp(pool) {
  const users = createUsersService(pool);
  const app = express();
  app.use(createSessionMiddleware({ pool, secret: 'probe-secret', isProduction: false }));
  app.get('/api/probe/sign-in/:id', (req, res) => {
    req.session.userId = Number(req.params.id);
    res.json({ ok: true });
  });
  const reply = (req, res) => res.json({ id: req.user.id, role: req.user.role });
  app.get('/api/probe/any', requireLogin(users), reply);
  app.get('/api/probe/password-page', requireLogin(users, { allowPasswordChange: true }), reply);
  app.get('/api/probe/admin', requireLogin(users), requireRole('admin'), reply);
  app.get('/api/probe/staff', requireLogin(users), requireRole('admin', 'adviser'), reply);
  app.use(errorHandler);
  return app;
}

describe.skipIf(!hasTestDb)('login and role guards', () => {
  let pool;
  let app;

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    app = createProbeApp(pool);
  });

  async function signedIn(user) {
    const agent = request.agent(app);
    await agent.get(`/api/probe/sign-in/${user.id}`);
    return agent;
  }

  describe('requireLogin', () => {
    it('answers 401 UNAUTHENTICATED without a session', async () => {
      const res = await request(app).get('/api/probe/any');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('lets a signed-in user through and gives the route the user', async () => {
      const user = await insertUser(pool, { role: 'student' });
      const res = await (await signedIn(user)).get('/api/probe/any');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: user.id, role: 'student' });
    });

    it('refuses a deactivated user at once and deletes their session', async () => {
      const user = await insertUser(pool);
      const agent = await signedIn(user);
      expect((await agent.get('/api/probe/any')).status).toBe(200);
      await pool.query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);
      const res = await agent.get('/api/probe/any');
      expect(res.status).toBe(401);
      const { rows } = await pool.query(
        `SELECT sid FROM session WHERE sess->>'userId' IS NOT NULL`,
      );
      expect(rows).toHaveLength(0);
    });

    it('refuses a session whose user no longer exists', async () => {
      const user = await insertUser(pool);
      const agent = await signedIn(user);
      await pool.query('DELETE FROM users WHERE id = $1', [user.id]);
      expect((await agent.get('/api/probe/any')).status).toBe(401);
    });

    it('blocks a user who must choose a new password first', async () => {
      const user = await insertUser(pool, { mustChangePassword: true });
      const res = await (await signedIn(user)).get('/api/probe/any');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    });

    it('lets that user reach the routes that are allowed to change the password', async () => {
      const user = await insertUser(pool, { mustChangePassword: true });
      const res = await (await signedIn(user)).get('/api/probe/password-page');
      expect(res.status).toBe(200);
    });
  });

  describe('requireRole', () => {
    it('lets the right role through', async () => {
      const admin = await insertUser(pool, { role: 'admin' });
      expect((await (await signedIn(admin)).get('/api/probe/admin')).status).toBe(200);
    });

    it.each(['adviser', 'student'])(
      'answers 403 FORBIDDEN to a %s on an admin route',
      async (role) => {
        const user = await insertUser(pool, { role });
        const res = await (await signedIn(user)).get('/api/probe/admin');
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      },
    );

    it('accepts any of several roles and refuses the rest', async () => {
      for (const [role, status] of [
        ['admin', 200],
        ['adviser', 200],
        ['student', 403],
      ]) {
        const user = await insertUser(pool, { role });
        expect((await (await signedIn(user)).get('/api/probe/staff')).status).toBe(status);
      }
    });

    it('notices a role change on the very next request', async () => {
      const user = await insertUser(pool, { role: 'admin' });
      const agent = await signedIn(user);
      expect((await agent.get('/api/probe/admin')).status).toBe(200);
      await pool.query(`UPDATE users SET role = 'student' WHERE id = $1`, [user.id]);
      expect((await agent.get('/api/probe/admin')).status).toBe(403);
    });

    it('answers 401, not 403, when nobody is signed in', async () => {
      const res = await request(app).get('/api/probe/admin');
      expect(res.status).toBe(401);
    });
  });
});
