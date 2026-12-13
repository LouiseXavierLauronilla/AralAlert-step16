import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import {
  TEST_PASSWORD,
  createTestApp,
  insertUser,
  loggedInClient,
  newClient,
} from '../helpers/app.js';

const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];

describe.skipIf(!hasTestDb)('authentication', () => {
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
    app = createTestApp(pool); // a fresh app also means a fresh login rate limit
  });

  describe('GET /api/csrf-token', () => {
    it('gives a token and starts a session cookie that scripts cannot read', async () => {
      const res = await request(app).get('/api/csrf-token');
      expect(res.status).toBe(200);
      expect(res.body.csrfToken).toMatch(/^[0-9a-f]{64}$/);
      const cookie = res.headers['set-cookie'][0];
      expect(cookie).toMatch(/^aralalert\.sid=/);
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).not.toContain('Secure'); // plain http in tests
    });

    it('gives the same token for the whole session', async () => {
      const client = await newClient(app);
      const again = await client.get('/api/csrf-token');
      expect(again.body.csrfToken).toBe(client.csrf);
    });

    it('marks the cookie Secure in production behind an https proxy', async () => {
      const prod = createTestApp(pool, { isProduction: true });
      const res = await request(prod).get('/api/csrf-token').set('X-Forwarded-Proto', 'https');
      expect(res.headers['set-cookie'][0]).toContain('Secure');
    });
  });

  describe('CSRF protection', () => {
    it('refuses a POST with no token', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'a@b.c', password: 'x' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CSRF_INVALID');
    });

    it('refuses a POST with a token from another session', async () => {
      const user = await insertUser(pool);
      const other = await newClient(app);
      const client = await newClient(app);
      client.csrf = other.csrf;
      const res = await client.login(user.email, user.password);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CSRF_INVALID');
    });

    it('refuses a token that is almost right', async () => {
      const client = await newClient(app);
      client.csrf = client.csrf.slice(0, -1) + (client.csrf.endsWith('0') ? '1' : '0');
      const res = await client.post('/api/auth/login', { email: 'a@b.c', password: 'x' });
      expect(res.status).toBe(403);
    });

    it('does not ask for a token on GET requests', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
    });
  });

  describe('POST /api/auth/login', () => {
    it('signs in, returns the user without the password hash and the role home page', async () => {
      const user = await insertUser(pool, {
        email: 'leo@school.edu',
        role: 'adviser',
        fullName: 'Leo Cruz',
      });
      const client = await newClient(app);
      const res = await client.login(user.email, user.password);
      expect(res.status).toBe(200);
      expect(res.body.user).toEqual({
        id: user.id,
        email: 'leo@school.edu',
        fullName: 'Leo Cruz',
        role: 'adviser',
        mustChangePassword: false,
      });
      expect(res.body.home).toBe('/adviser/dashboard');
      expect(res.body.csrfToken).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(res.body)).not.toContain('$2');

      const me = await client.get('/api/me');
      expect(me.status).toBe(200);
      expect(me.body.user.email).toBe('leo@school.edu');
    });

    it.each([
      ['admin', '/admin/dashboard'],
      ['adviser', '/adviser/dashboard'],
      ['student', '/student/status'],
    ])('sends a %s to %s', async (role, home) => {
      const user = await insertUser(pool, { role });
      const res = await (await newClient(app)).login(user.email, user.password);
      expect(res.body.home).toBe(home);
    });

    it('sends someone who must choose a new password to that page first', async () => {
      const user = await insertUser(pool, { mustChangePassword: true });
      const res = await (await newClient(app)).login(user.email, user.password);
      expect(res.status).toBe(200);
      expect(res.body.user.mustChangePassword).toBe(true);
      expect(res.body.home).toBe('/change-password');
    });

    it('ignores capital letters and spaces around the email', async () => {
      const user = await insertUser(pool, { email: 'leo@school.edu' });
      const res = await (await newClient(app)).login('  LEO@School.EDU ', user.password);
      expect(res.status).toBe(200);
    });

    it('gives the same answer for a wrong password, an unknown email and a deactivated account', async () => {
      const active = await insertUser(pool);
      const inactive = await insertUser(pool, { isActive: false });
      const answers = [];
      for (const [email, password] of [
        [active.email, 'not the password'],
        ['nobody@school.edu', TEST_PASSWORD],
        [inactive.email, inactive.password],
      ]) {
        const res = await (await newClient(app)).login(email, password);
        expect(res.status).toBe(401);
        answers.push(res.body);
      }
      expect(answers[0]).toEqual(answers[1]);
      expect(answers[1]).toEqual(answers[2]);
      expect(answers[0].error.code).toBe('INVALID_CREDENTIALS');
      expect(answers[0].error.message).toBe('Email or password is incorrect.');
    });

    it('lists the missing fields when the form is empty', async () => {
      const client = await newClient(app);
      const res = await client.post('/api/auth/login', {});
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
      expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'password']);
    });

    it('does not break on a password that is not text', async () => {
      const client = await newClient(app);
      const res = await client.post('/api/auth/login', { email: 'a@b.c', password: { $ne: '' } });
      expect(res.status).toBe(400);
      expect(res.body.error.fields.password).toBeTruthy();
    });

    it('records the sign-in time', async () => {
      const user = await insertUser(pool);
      await (await newClient(app)).login(user.email, user.password);
      const { rows } = await pool.query('SELECT last_login_at FROM users WHERE id = $1', [user.id]);
      expect(rows[0].last_login_at).toBeInstanceOf(Date);
    });

    it('starts a new session on login, so an id planted before login is worthless', async () => {
      const user = await insertUser(pool);
      const before = await request(app).get('/api/csrf-token');
      const oldCookie = cookieOf(before);

      const login = await request(app)
        .post('/api/auth/login')
        .set('Cookie', oldCookie)
        .set('X-CSRF-Token', before.body.csrfToken)
        .send({ email: user.email, password: user.password });
      expect(login.status).toBe(200);
      expect(cookieOf(login)).not.toBe(oldCookie);

      const stale = await request(app).get('/api/me').set('Cookie', oldCookie);
      expect(stale.status).toBe(401);
      const fresh = await request(app).get('/api/me').set('Cookie', cookieOf(login));
      expect(fresh.status).toBe(200);
    });

    it('keeps the session in the database for 30 minutes and extends it on each request', async () => {
      const user = await insertUser(pool);
      const client = await loggedInClient(app, user);
      const { rows } = await pool.query(
        `SELECT expire > now() + interval '29 minutes' AS long_enough,
                expire < now() + interval '31 minutes' AS short_enough FROM session`,
      );
      expect(rows).toEqual([{ long_enough: true, short_enough: true }]);

      const me = await client.get('/api/me');
      expect(me.headers['set-cookie']?.[0]).toMatch(/^aralalert\.sid=/);
    });

    it('removes expired sessions from the table at sign-in', async () => {
      await pool.query(
        `INSERT INTO session (sid, sess, expire) VALUES ('old-one', '{}', now() - interval '1 hour')`,
      );
      const user = await insertUser(pool);
      await loggedInClient(app, user);
      const { rows } = await pool.query(`SELECT sid FROM session WHERE sid = 'old-one'`);
      expect(rows).toHaveLength(0);
    });
  });

  describe('login rate limit', () => {
    it('blocks the sixth failed attempt in a minute, even with the right password', async () => {
      const user = await insertUser(pool);
      for (let i = 0; i < 5; i++) {
        const res = await (await newClient(app)).login(user.email, 'wrong password');
        expect(res.status).toBe(401);
      }
      const blocked = await (await newClient(app)).login(user.email, user.password);
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    });

    it('does not count successful sign-ins', async () => {
      const user = await insertUser(pool);
      for (let i = 0; i < 8; i++) {
        const res = await (await newClient(app)).login(user.email, user.password);
        expect(res.status).toBe(200);
      }
    });

    it('counts each address separately, using the address the proxy reports', async () => {
      const user = await insertUser(pool);
      for (let i = 0; i < 5; i++) {
        await (await newClient(app, { ip: '203.0.113.1' })).login(user.email, 'wrong password');
      }
      const same = await (
        await newClient(app, { ip: '203.0.113.1' })
      ).login(user.email, user.password);
      expect(same.status).toBe(429);
      const other = await (
        await newClient(app, { ip: '203.0.113.2' })
      ).login(user.email, user.password);
      expect(other.status).toBe(200);
    });

    it('lets a person try again when the window has passed', async () => {
      const quick = createTestApp(pool, { loginRateLimit: { limit: 2, windowMs: 300 } });
      const user = await insertUser(pool);
      await (await newClient(quick)).login(user.email, 'wrong password');
      await (await newClient(quick)).login(user.email, 'wrong password');
      expect((await (await newClient(quick)).login(user.email, user.password)).status).toBe(429);
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect((await (await newClient(quick)).login(user.email, user.password)).status).toBe(200);
    });
  });

  describe('the address used for the rate limit and the audit log', () => {
    // A proxy adds the address it saw to the END of X-Forwarded-For, so with one
    // trusted proxy only the last entry can be believed; the rest is client-supplied.
    const header = '198.51.100.99, 203.0.113.7';

    const loginFrom = async (application, forwardedFor) => {
      const user = await insertUser(pool);
      const client = await newClient(application);
      await client.agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', client.csrf)
        .set('X-Forwarded-For', forwardedFor)
        .send({ email: user.email, password: user.password });
      return (await pool.query('SELECT ip_address FROM audit_logs ORDER BY id DESC LIMIT 1'))
        .rows[0].ip_address;
    };

    it('believes only the last entry when one proxy is trusted (the default)', async () => {
      expect(await loginFrom(app, header)).toBe('203.0.113.7');
    });

    it('reaches one entry further back when two proxies are trusted', async () => {
      const behindTwo = createTestApp(pool, { trustProxy: 2 });
      expect(await loginFrom(behindTwo, `${header}, 10.0.0.1`)).toBe('203.0.113.7');
    });

    it('cannot be fooled by an address the client adds itself', async () => {
      expect(await loginFrom(app, '198.51.100.99, 198.51.100.1, 203.0.113.7')).toBe('203.0.113.7');
    });
  });

  describe('GET /api/me', () => {
    it('answers 401 when nobody is signed in', async () => {
      const res = await request(app).get('/api/me');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('stops working as soon as the account is deactivated', async () => {
      const user = await insertUser(pool);
      const client = await loggedInClient(app, user);
      expect((await client.get('/api/me')).status).toBe(200);
      await pool.query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);
      expect((await client.get('/api/me')).status).toBe(401);
    });

    it('shows when the person has to choose a new password', async () => {
      const user = await insertUser(pool, { mustChangePassword: true });
      const client = await loggedInClient(app, user);
      const res = await client.get('/api/me');
      expect(res.status).toBe(200);
      expect(res.body.user.mustChangePassword).toBe(true);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('ends the session and removes it from the database', async () => {
      const user = await insertUser(pool);
      const client = await loggedInClient(app, user);
      const res = await client.post('/api/auth/logout', {});
      expect(res.status).toBe(204);
      expect(res.headers['set-cookie'][0]).toMatch(/^aralalert\.sid=;/);
      expect((await client.get('/api/me')).status).toBe(401);
      const { rows } = await pool.query(
        `SELECT sid FROM session WHERE sess->>'userId' IS NOT NULL`,
      );
      expect(rows).toHaveLength(0);
    });

    it('is fine when nobody is signed in', async () => {
      const client = await newClient(app);
      expect((await client.post('/api/auth/logout', {})).status).toBe(204);
    });

    it('still needs the CSRF token', async () => {
      const user = await insertUser(pool);
      const client = await loggedInClient(app, user);
      client.csrf = 'nope';
      expect((await client.post('/api/auth/logout', {})).status).toBe(403);
      expect((await client.get('/api/me')).status).toBe(200);
    });
  });

  describe('POST /api/auth/change-password', () => {
    const NEW_PASSWORD = 'a brand new passphrase';

    it('needs a signed-in user', async () => {
      const client = await newClient(app);
      const res = await client.post('/api/auth/change-password', {
        currentPassword: TEST_PASSWORD,
        newPassword: NEW_PASSWORD,
      });
      expect(res.status).toBe(401);
    });

    it('changes the password, clears the must-change flag and keeps the person signed in', async () => {
      const user = await insertUser(pool, { mustChangePassword: true });
      const client = await loggedInClient(app, user);
      const res = await client.post('/api/auth/change-password', {
        currentPassword: user.password,
        newPassword: NEW_PASSWORD,
      });
      expect(res.status).toBe(200);
      expect(res.body.user.mustChangePassword).toBe(false);
      expect(res.body.home).toBe('/adviser/dashboard');
      client.csrf = res.body.csrfToken;
      expect((await client.get('/api/me')).status).toBe(200);

      expect((await (await newClient(app)).login(user.email, user.password)).status).toBe(401);
      expect((await (await newClient(app)).login(user.email, NEW_PASSWORD)).status).toBe(200);
    });

    it('signs the account out everywhere else, but not the browser that changed it', async () => {
      const user = await insertUser(pool);
      const laptop = await loggedInClient(app, user);
      const phone = await loggedInClient(app, user);
      const res = await laptop.post('/api/auth/change-password', {
        currentPassword: user.password,
        newPassword: NEW_PASSWORD,
      });
      laptop.csrf = res.body.csrfToken;
      expect((await phone.get('/api/me')).status).toBe(401);
      expect((await laptop.get('/api/me')).status).toBe(200);
    });

    it('does not touch other people sessions', async () => {
      const user = await insertUser(pool);
      const bystander = await insertUser(pool);
      const other = await loggedInClient(app, bystander);
      const client = await loggedInClient(app, user);
      await client.post('/api/auth/change-password', {
        currentPassword: user.password,
        newPassword: NEW_PASSWORD,
      });
      expect((await other.get('/api/me')).status).toBe(200);
    });

    it('refuses a wrong current password and tells which field', async () => {
      const user = await insertUser(pool);
      const client = await loggedInClient(app, user);
      const res = await client.post('/api/auth/change-password', {
        currentPassword: 'not it',
        newPassword: NEW_PASSWORD,
      });
      expect(res.status).toBe(400);
      expect(res.body.error.fields.currentPassword).toMatch(/incorrect/);
      expect((await (await newClient(app)).login(user.email, user.password)).status).toBe(200);
    });

    it.each([
      ['too short', 'short', /at least 10/],
      ['too long', 'x'.repeat(73), /too long/],
      ['the same as the old one', TEST_PASSWORD, /different/],
    ])('refuses a new password that is %s', async (name, newPassword, message) => {
      const user = await insertUser(pool);
      const client = await loggedInClient(app, user);
      const res = await client.post('/api/auth/change-password', {
        currentPassword: user.password,
        newPassword,
      });
      expect(res.status).toBe(400);
      expect(res.body.error.fields.newPassword).toMatch(message);
    });

    it('slows down someone guessing the current password', async () => {
      const user = await insertUser(pool);
      const client = await loggedInClient(app, user);
      for (let i = 0; i < 5; i++) {
        const res = await client.post('/api/auth/change-password', {
          currentPassword: `guess number ${i}`,
          newPassword: NEW_PASSWORD,
        });
        expect(res.status).toBe(400);
      }
      const res = await client.post('/api/auth/change-password', {
        currentPassword: user.password,
        newPassword: NEW_PASSWORD,
      });
      expect(res.status).toBe(429);
    });
  });

  describe('audit trail', () => {
    const auditRows = async () =>
      (await pool.query('SELECT user_id, action, details, ip_address FROM audit_logs ORDER BY id'))
        .rows;

    it('records a sign-in with the address it came from', async () => {
      const user = await insertUser(pool);
      await (await newClient(app, { ip: '203.0.113.7' })).login(user.email, user.password);
      expect(await auditRows()).toEqual([
        { user_id: user.id, action: 'login', details: null, ip_address: '203.0.113.7' },
      ]);
    });

    it('records why a sign-in failed, never what was typed', async () => {
      const known = await insertUser(pool, { email: 'known@school.edu' });
      const inactive = await insertUser(pool, { isActive: false });
      await (await newClient(app)).login(known.email, 'hunter2 hunter2');
      await (await newClient(app)).login('typo-person@school.edu', 'hunter2 hunter2');
      await (await newClient(app)).login(inactive.email, inactive.password);

      const rows = await auditRows();
      expect(rows.map((r) => [r.user_id, r.action, r.details])).toEqual([
        [known.id, 'login_failed', { reason: 'bad_password' }],
        [null, 'login_failed', { reason: 'unknown_email' }],
        [inactive.id, 'login_failed', { reason: 'inactive' }],
      ]);
      const text = JSON.stringify(rows);
      expect(text).not.toContain('hunter2');
      expect(text).not.toContain('typo-person');
    });

    it('records sign-out and password changes', async () => {
      const user = await insertUser(pool);
      const client = await loggedInClient(app, user);
      const res = await client.post('/api/auth/change-password', {
        currentPassword: user.password,
        newPassword: 'a brand new passphrase',
      });
      client.csrf = res.body.csrfToken;
      await client.post('/api/auth/logout', {});
      expect((await auditRows()).map((r) => r.action)).toEqual([
        'login',
        'password_change',
        'logout',
      ]);
    });
  });
});
