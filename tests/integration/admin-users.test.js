import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import {
  TEST_PASSWORD,
  createTestApp,
  insertUser,
  loggedInClient,
  newClient,
} from '../helpers/app.js';

describe.skipIf(!hasTestDb)('admin: manage users', () => {
  let pool;
  let app;
  let admin;
  let client; // signed in as admin

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    // Quick sign-ins: the rate limit is not what these tests are about.
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
    admin = await insertUser(pool, {
      role: 'admin',
      email: 'admin@school.edu',
      fullName: 'Ada Admin',
    });
    client = await loggedInClient(app, admin);
  });

  const newUserBody = (overrides = {}) => ({
    email: 'maria@school.edu',
    fullName: 'Maria Santos',
    role: 'adviser',
    ...overrides,
  });
  const auditRows = async () =>
    (
      await pool.query(
        'SELECT user_id, action, entity, entity_id, details FROM audit_logs ORDER BY id',
      )
    ).rows;

  describe('who may use it', () => {
    const calls = [
      ['GET', '/api/admin/users', undefined],
      ['POST', '/api/admin/users', newUserBody()],
      ['PATCH', '/api/admin/users/1', { fullName: 'X' }],
    ];

    it.each(calls)('%s %s answers 401 to a visitor', async (method, path, body) => {
      const visitor = await newClient(app);
      const res = await (method === 'GET'
        ? visitor.get(path)
        : visitor[method.toLowerCase()](path, body));
      expect(res.status).toBe(401);
    });

    it.each(['adviser', 'student'])('answers 403 to a %s on every route', async (role) => {
      const other = await loggedInClient(app, await insertUser(pool, { role }));
      for (const [method, path, body] of calls) {
        const res = await (method === 'GET'
          ? other.get(path)
          : other[method.toLowerCase()](path, body));
        expect(res.status, `${method} ${path}`).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
      const count = await pool.query('SELECT count(*) AS n FROM users');
      expect(count.rows[0].n).toBe(2); // the admin and this user; nobody new
    });

    it('answers 403 to an admin who still has a temporary password', async () => {
      const temp = await insertUser(pool, { role: 'admin', mustChangePassword: true });
      const tempClient = await loggedInClient(app, temp);
      const res = await tempClient.get('/api/admin/users');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    });

    it('needs the CSRF token on POST and PATCH', async () => {
      client.csrf = 'wrong';
      expect((await client.post('/api/admin/users', newUserBody())).status).toBe(403);
      expect((await client.patch('/api/admin/users/1', { fullName: 'X' })).status).toBe(403);
    });
  });

  describe('GET /api/admin/users', () => {
    it('lists users by name without any password data', async () => {
      await insertUser(pool, { email: 'zed@school.edu', fullName: 'Zed Reyes', role: 'student' });
      await insertUser(pool, {
        email: 'bea@school.edu',
        fullName: 'Bea Cruz',
        role: 'adviser',
        isActive: false,
      });
      const res = await client.get('/api/admin/users');
      expect(res.status).toBe(200);
      expect(res.body.users.map((u) => u.fullName)).toEqual(['Ada Admin', 'Bea Cruz', 'Zed Reyes']);
      expect(res.body.users[1]).toEqual({
        id: expect.any(Number),
        email: 'bea@school.edu',
        fullName: 'Bea Cruz',
        role: 'adviser',
        isActive: false,
        mustChangePassword: false,
        lastLoginAt: null,
        createdAt: expect.any(String),
        linkedStudent: null,
      });
      expect(JSON.stringify(res.body)).not.toMatch(/\$2|password_?hash|passwordHash/);
    });

    it('shows when someone last signed in', async () => {
      const res = await client.get('/api/admin/users');
      expect(res.body.users[0].lastLoginAt).toEqual(expect.any(String));
    });

    it('filters by role', async () => {
      await insertUser(pool, { role: 'student', fullName: 'Stu Dent' });
      const res = await client.get('/api/admin/users?role=student');
      expect(res.body.users.map((u) => u.fullName)).toEqual(['Stu Dent']);
    });

    it('searches names and emails without caring about capitals', async () => {
      await insertUser(pool, { email: 'maria@school.edu', fullName: 'Maria Santos' });
      await insertUser(pool, { email: 'jose@school.edu', fullName: 'Jose Cruz' });
      expect((await client.get('/api/admin/users?q=SANTOS')).body.users).toHaveLength(1);
      expect((await client.get('/api/admin/users?q=jose@')).body.users).toHaveLength(1);
      expect((await client.get('/api/admin/users?q=nobody')).body.users).toHaveLength(0);
    });

    it('treats % and _ in a search as plain characters', async () => {
      await insertUser(pool, { fullName: 'Plain Name' });
      expect((await client.get('/api/admin/users?q=%25')).body.users).toHaveLength(0);
      expect((await client.get('/api/admin/users?q=_')).body.users).toHaveLength(0);
    });

    it('rejects a role that does not exist', async () => {
      const res = await client.get('/api/admin/users?role=teacher');
      expect(res.status).toBe(400);
      expect(res.body.error.fields.role).toBeTruthy();
    });
  });

  describe('POST /api/admin/users', () => {
    it('creates an account with a temporary password that must be changed at first sign-in', async () => {
      const res = await client.post(
        '/api/admin/users',
        newUserBody({ email: '  Maria@School.EDU ' }),
      );
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({
        email: 'maria@school.edu',
        fullName: 'Maria Santos',
        role: 'adviser',
        isActive: true,
        mustChangePassword: true,
      });
      expect(res.body.temporaryPassword).toHaveLength(12);
      expect(JSON.stringify(res.body.user)).not.toContain(res.body.temporaryPassword);

      const login = await (
        await newClient(app)
      ).login('maria@school.edu', res.body.temporaryPassword);
      expect(login.status).toBe(200);
      expect(login.body.user.mustChangePassword).toBe(true);
      expect(login.body.home).toBe('/change-password');
    });

    it('stores only a hash of the temporary password', async () => {
      const res = await client.post('/api/admin/users', newUserBody());
      const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [
        res.body.user.id,
      ]);
      expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
      expect(rows[0].password_hash).not.toContain(res.body.temporaryPassword);
    });

    it('lists what is wrong with each field', async () => {
      const res = await client.post('/api/admin/users', {
        email: 'not an email',
        fullName: '   ',
        role: 'teacher',
      });
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'fullName', 'role']);
    });

    it('lists every field when the body is empty', async () => {
      const res = await client.post('/api/admin/users', {});
      expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'fullName', 'role']);
    });

    it('does not accept a password or other extra data from the request', async () => {
      const res = await client.post(
        '/api/admin/users',
        newUserBody({ password: 'chosen by attacker', isActive: false, mustChangePassword: false }),
      );
      expect(res.status).toBe(201);
      expect(res.body.user.isActive).toBe(true);
      expect(res.body.user.mustChangePassword).toBe(true);
      const login = await (await newClient(app)).login('maria@school.edu', 'chosen by attacker');
      expect(login.status).toBe(401);
    });

    it('answers 409 when the email is already used, whatever the capitals', async () => {
      await insertUser(pool, { email: 'maria@school.edu' });
      const res = await client.post('/api/admin/users', newUserBody({ email: 'MARIA@school.edu' }));
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_TAKEN');
      expect(res.body.error.fields.email).toMatch(/already/);
    });

    it('writes an audit entry that names the role but never the password', async () => {
      const res = await client.post('/api/admin/users', newUserBody());
      const rows = (await auditRows()).filter((r) => r.action === 'user.create');
      expect(rows).toEqual([
        {
          user_id: admin.id,
          action: 'user.create',
          entity: 'user',
          entity_id: String(res.body.user.id),
          details: { role: 'adviser' },
        },
      ]);
      expect(JSON.stringify(await auditRows())).not.toContain(res.body.temporaryPassword);
    });
  });

  describe('PATCH /api/admin/users/:id', () => {
    let target;
    beforeEach(async () => {
      target = await insertUser(pool, {
        email: 'target@school.edu',
        fullName: 'Tina Target',
        role: 'adviser',
      });
    });
    const patch = (body, id = target.id) => client.patch(`/api/admin/users/${id}`, body);

    it('changes the name, email and role', async () => {
      const res = await patch({
        fullName: 'Tina T. Reyes',
        email: 'Tina@School.edu',
        role: 'admin',
      });
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({
        id: target.id,
        fullName: 'Tina T. Reyes',
        email: 'tina@school.edu',
        role: 'admin',
      });
    });

    it('leaves the fields it was not given alone', async () => {
      await patch({ fullName: 'Only Name' });
      const { rows } = await pool.query('SELECT email, role, is_active FROM users WHERE id = $1', [
        target.id,
      ]);
      expect(rows[0]).toEqual({ email: 'target@school.edu', role: 'adviser', is_active: true });
    });

    it('applies a role change on that person’s very next request', async () => {
      const targetClient = await loggedInClient(app, target);
      await targetClient.get('/adviser/dashboard').expect(200);
      await patch({ role: 'admin' });
      await targetClient.get('/adviser/dashboard').expect(403);
    });

    it('deactivates an account: it cannot sign in and its sessions end', async () => {
      const targetClient = await loggedInClient(app, target);
      const res = await patch({ isActive: false });
      expect(res.status).toBe(200);
      expect(res.body.user.isActive).toBe(false);
      expect((await targetClient.get('/api/me')).status).toBe(401);
      const { rows } = await pool.query(`SELECT sid FROM session WHERE sess->>'userId' = $1`, [
        String(target.id),
      ]);
      expect(rows).toHaveLength(0);
      expect((await (await newClient(app)).login(target.email, target.password)).status).toBe(401);
    });

    it('reactivates an account', async () => {
      await patch({ isActive: false });
      await patch({ isActive: true });
      expect((await (await newClient(app)).login(target.email, target.password)).status).toBe(200);
    });

    it('resets a password: new temporary password, must change, old password and sessions gone', async () => {
      const targetClient = await loggedInClient(app, target);
      const res = await patch({ resetPassword: true });
      expect(res.status).toBe(200);
      expect(res.body.temporaryPassword).toHaveLength(12);
      expect(res.body.user.mustChangePassword).toBe(true);
      expect((await targetClient.get('/api/me')).status).toBe(401);
      expect((await (await newClient(app)).login(target.email, target.password)).status).toBe(401);
      const login = await (await newClient(app)).login(target.email, res.body.temporaryPassword);
      expect(login.status).toBe(200);
      expect(login.body.home).toBe('/change-password');
    });

    it('does not return a temporary password unless one was asked for', async () => {
      const res = await patch({ fullName: 'Same Person' });
      expect(res.body).not.toHaveProperty('temporaryPassword');
    });

    it('answers 409 when the new email belongs to someone else', async () => {
      await insertUser(pool, { email: 'taken@school.edu' });
      const res = await patch({ email: 'TAKEN@school.edu' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_TAKEN');
    });

    it('can save an email unchanged apart from capitals', async () => {
      expect((await patch({ email: 'TARGET@school.edu' })).status).toBe(200);
    });

    it('answers 400 when there is nothing valid to change', async () => {
      expect((await patch({})).status).toBe(400);
      expect((await patch({ role: 'wizard' })).status).toBe(400);
      expect((await patch({ isActive: 'yes' })).status).toBe(400);
    });

    it('cannot be used to write a password hash or any other column', async () => {
      const res = await patch({ passwordHash: 'x', password_hash: 'y', id: 999 });
      expect(res.status).toBe(400);
      const { rows } = await pool.query('SELECT id, password_hash FROM users WHERE id = $1', [
        target.id,
      ]);
      expect(rows[0].password_hash).toMatch(/^\$2/);
    });

    it('answers 404 for a user that does not exist or an id that is not a number', async () => {
      expect((await patch({ fullName: 'X' }, 99999)).status).toBe(404);
      expect((await patch({ fullName: 'X' }, 'abc')).status).toBe(404);
      expect((await patch({ fullName: 'X' }, '1abc')).status).toBe(404);
    });

    it('records each kind of change in the audit log', async () => {
      await patch({ fullName: 'New Name', role: 'admin' });
      await patch({ isActive: false });
      await patch({ isActive: true });
      await patch({ resetPassword: true });
      const rows = (await auditRows()).filter((r) => r.action.startsWith('user.'));
      expect(rows.map((r) => r.action)).toEqual([
        'user.update',
        'user.deactivate',
        'user.reactivate',
        'user.reset_password',
      ]);
      expect(rows[0].details).toEqual({
        fields: ['fullName', 'role'],
        role: { from: 'adviser', to: 'admin' },
      });
      expect(rows.every((r) => r.user_id === admin.id && r.entity_id === String(target.id))).toBe(
        true,
      );
    });

    describe('protecting the admin from locking themselves out', () => {
      it('cannot deactivate their own account', async () => {
        const res = await patch({ isActive: false }, admin.id);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('SELF_LOCKOUT');
        expect((await client.get('/api/me')).status).toBe(200);
      });

      it('cannot change their own role', async () => {
        const res = await patch({ role: 'adviser' }, admin.id);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('SELF_LOCKOUT');
      });

      it('cannot reset their own password here; Change password is for that', async () => {
        const res = await patch({ resetPassword: true }, admin.id);
        expect(res.status).toBe(409);
        expect(res.body.error.message).toMatch(/Change password/);
        expect((await (await newClient(app)).login(admin.email, TEST_PASSWORD)).status).toBe(200);
      });

      it('may still change their own name and email', async () => {
        const res = await patch({ fullName: 'Ada B. Admin', email: 'ada@school.edu' }, admin.id);
        expect(res.status).toBe(200);
        expect(res.body.user.fullName).toBe('Ada B. Admin');
      });

      it('may "change" their role to the one they already have', async () => {
        expect((await patch({ role: 'admin', isActive: true }, admin.id)).status).toBe(200);
      });
    });
  });
});
