import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { createTestApp, insertUser, loggedInClient } from '../helpers/app.js';

describe.skipIf(!hasTestDb)('who may open which page', () => {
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
    app = createTestApp(pool);
  });

  describe('pages anyone may open', () => {
    it.each(['/', '/login'])('shows %s to a visitor', async (path) => {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.type).toBe('text/html');
    });
  });

  describe('the landing page', () => {
    it('is not stored by the browser, because a signed-in person is sent elsewhere', async () => {
      const res = await request(app).get('/');
      expect(res.headers['cache-control']).toBe('no-store');
    });
  });

  describe('a visitor who is not signed in', () => {
    it.each([
      '/admin/users',
      '/admin/dashboard',
      '/adviser/dashboard',
      '/adviser/import',
      '/adviser/students/5',
      '/model-report',
      '/backtest',
      '/student/status',
      '/change-password',
    ])('is sent from %s to the login page, which remembers where they were going', async (path) => {
      const res = await request(app).get(path);
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(`/login?next=${encodeURIComponent(path)}`);
    });

    it('keeps the query string out of the remembered address', async () => {
      const res = await request(app).get('/admin/users?q=x&evil=//example.com');
      expect(res.headers.location).toBe('/login?next=%2Fadmin%2Fusers');
    });
  });

  describe('each role', () => {
    it.each([
      ['admin', '/admin/users', 200],
      ['admin', '/admin/dashboard', 200],
      ['admin', '/adviser/dashboard', 403],
      ['admin', '/student/status', 403],
      ['adviser', '/adviser/dashboard', 200],
      ['adviser', '/adviser/import', 200],
      ['adviser', '/adviser/students/5', 200],
      ['adviser', '/model-report', 200],
      ['admin', '/adviser/import', 403],
      ['admin', '/adviser/students/5', 403],
      ['admin', '/model-report', 200],
      ['adviser', '/backtest', 200],
      ['admin', '/backtest', 200],
      ['student', '/backtest', 403],
      ['student', '/adviser/import', 403],
      ['student', '/model-report', 403],
      ['adviser', '/admin/users', 403],
      ['adviser', '/student/status', 403],
      ['student', '/student/status', 200],
      ['student', '/admin/users', 403],
      ['student', '/adviser/dashboard', 403],
    ])('as %s, opening %s gives %i', async (role, path, status) => {
      const client = await loggedInClient(app, await insertUser(pool, { role }));
      const res = await client.get(path);
      expect(res.status).toBe(status);
      expect(res.type).toBe('text/html');
      if (status === 403) expect(res.text).toContain('have access to this page');
    });

    it.each([
      ['admin', '/admin/dashboard'],
      ['adviser', '/adviser/dashboard'],
      ['student', '/student/status'],
    ])('as %s, /login goes straight to %s', async (role, home) => {
      const client = await loggedInClient(app, await insertUser(pool, { role }));
      const res = await client.get('/login');
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(home);
    });

    it.each([
      ['admin', '/admin/dashboard'],
      ['adviser', '/adviser/dashboard'],
      ['student', '/student/status'],
    ])('as %s, the logo (the landing page /) goes straight to %s', async (role, home) => {
      const client = await loggedInClient(app, await insertUser(pool, { role }));
      const res = await client.get('/');
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(home);
    });

    it('gives a student the My status page, not the old placeholder', async () => {
      const client = await loggedInClient(app, await insertUser(pool, { role: 'student' }));
      const res = await client.get('/student/status');
      expect(res.status).toBe(200);
      expect(res.text).toContain('/js/pages/student-status.js');
      expect(res.text).toContain('/css/pages/student-status.css');
      expect(res.text).toContain('id="status-page"');
      expect(res.text).toContain('id="subject-line"');
      expect(res.text).toContain('id="term-line"');
      expect(res.text).not.toContain('Student results are not part of this version yet');
    });

    it('may open the change-password page', async () => {
      const client = await loggedInClient(app, await insertUser(pool, { role: 'student' }));
      expect((await client.get('/change-password')).status).toBe(200);
    });
  });

  describe('private pages', () => {
    it('are never stored by the browser, so Back after sign-out shows nothing', async () => {
      const client = await loggedInClient(app, await insertUser(pool, { role: 'admin' }));
      const res = await client.get('/admin/users');
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('stop opening the moment the account is deactivated', async () => {
      const user = await insertUser(pool, { role: 'adviser' });
      const client = await loggedInClient(app, user);
      expect((await client.get('/adviser/dashboard')).status).toBe(200);
      await pool.query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);
      const res = await client.get('/adviser/dashboard');
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('/login');
    });
  });

  describe('someone who has to choose a new password', () => {
    it.each(['/admin/users', '/admin/dashboard', '/login', '/'])(
      'is sent from %s to the change-password page',
      async (path) => {
        const user = await insertUser(pool, { role: 'admin', mustChangePassword: true });
        const client = await loggedInClient(app, user);
        const res = await client.get(path);
        expect(res.status).toBe(302);
        expect(res.headers.location).toBe('/change-password');
      },
    );

    it('can open the change-password page itself', async () => {
      const user = await insertUser(pool, { mustChangePassword: true });
      const client = await loggedInClient(app, user);
      expect((await client.get('/change-password')).status).toBe(200);
    });
  });

  it('still serves the 404 page for pages that do not exist', async () => {
    const res = await request(app).get('/admin/nothing-here');
    expect(res.status).toBe(404);
  });

  it('does not serve private HTML files through their file path', async () => {
    for (const path of ['/admin/users.html', '/login.html', '/student/status.html']) {
      expect((await request(app).get(path)).status).toBe(404);
    }
  });
});
