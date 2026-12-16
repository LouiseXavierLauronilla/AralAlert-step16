import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertPrediction, insertSection, insertStudent, insertTerm } from '../helpers/adviser.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';

describe.skipIf(!hasTestDb)('admin: delete users', () => {
  let pool;
  let app;
  let admin;
  let client;

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
    admin = await insertUser(pool, {
      role: 'admin',
      email: 'admin@school.edu',
      fullName: 'Ada Admin',
    });
    client = await loggedInClient(app, admin);
  });

  const deleteCheck = (id) => client.get(`/api/admin/users/${id}/delete-check`);
  const remove = (id, body) => client.delete(`/api/admin/users/${id}`, body);
  const userExists = async (id) =>
    (await pool.query('SELECT id FROM users WHERE id = $1', [id])).rows.length > 0;
  const auditDeletes = async () =>
    (
      await pool.query(
        `SELECT user_id, action, entity, entity_id, details FROM audit_logs WHERE action = 'user.delete'`,
      )
    ).rows;

  describe('who may use it', () => {
    it('answers 401 to a visitor', async () => {
      const visitor = await newClient(app);
      const target = await insertUser(pool, { role: 'student' });
      expect((await visitor.get(`/api/admin/users/${target.id}/delete-check`)).status).toBe(401);
      expect(
        (await visitor.delete(`/api/admin/users/${target.id}`, { confirm: true })).status,
      ).toBe(401);
    });

    it.each(['adviser', 'student'])('answers 403 to a %s', async (role) => {
      const other = await loggedInClient(app, await insertUser(pool, { role }));
      const target = await insertUser(pool, { role: 'student', email: 'gone@school.edu' });
      expect((await other.get(`/api/admin/users/${target.id}/delete-check`)).status).toBe(403);
      const res = await other.delete(`/api/admin/users/${target.id}`, { confirm: true });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(await userExists(target.id)).toBe(true);
    });

    it('needs the CSRF token on DELETE', async () => {
      const target = await insertUser(pool, { role: 'student' });
      client.csrf = 'wrong';
      expect((await remove(target.id, { confirm: true })).status).toBe(403);
      expect(await userExists(target.id)).toBe(true);
    });
  });

  describe('GET /api/admin/users/:id/delete-check', () => {
    it('returns the role and zeros for a student account', async () => {
      const student = await insertUser(pool, { role: 'student', fullName: 'Ana Santos' });
      const res = await deleteCheck(student.id);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ role: 'student', classRecords: 0, students: 0 });
    });

    it('returns the role and zeros for an adviser with no class records', async () => {
      const adviser = await insertUser(pool, { role: 'adviser' });
      const res = await deleteCheck(adviser.id);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ role: 'adviser', classRecords: 0, students: 0 });
    });

    it('counts class records and the students on them', async () => {
      const adviser = await insertUser(pool, { role: 'adviser' });
      const termId = await insertTerm(pool);
      const a = await insertSection(pool, { code: 'BSIT-3A', adviserId: adviser.id, termId });
      const b = await insertSection(pool, { code: 'BSIT-3B', adviserId: adviser.id, termId });
      await insertStudent(pool, { sectionId: a, termId });
      await insertStudent(pool, { sectionId: a, termId });
      await insertStudent(pool, { sectionId: b, termId });
      const res = await deleteCheck(adviser.id);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ role: 'adviser', classRecords: 2, students: 3 });
    });

    it('answers 404 for a user that does not exist or an id that is not a number', async () => {
      expect((await deleteCheck(99999)).status).toBe(404);
      expect((await deleteCheck('abc')).status).toBe(404);
    });
  });

  describe('DELETE /api/admin/users/:id', () => {
    it('deletes a student account after one confirmation and leaves the class row', async () => {
      const adviser = await insertUser(pool, { role: 'adviser' });
      const termId = await insertTerm(pool);
      const sectionId = await insertSection(pool, {
        code: 'BSIT-3A',
        adviserId: adviser.id,
        termId,
      });
      const record = await insertStudent(pool, { sectionId, termId });
      const student = await insertUser(pool, { role: 'student', fullName: 'Ana Santos' });
      await pool.query('UPDATE students SET user_id = $1 WHERE id = $2', [student.id, record.id]);

      const res = await remove(student.id, { confirm: true });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        deleted: true,
        role: 'student',
        classRecords: 0,
        students: 0,
      });
      expect(await userExists(student.id)).toBe(false);
      const { rows } = await pool.query('SELECT user_id, last_name FROM students WHERE id = $1', [
        record.id,
      ]);
      expect(rows).toEqual([{ user_id: null, last_name: 'Santos' }]);
    });

    it('deletes an adviser with no class records after one confirmation', async () => {
      const adviser = await insertUser(pool, { role: 'adviser', email: 'empty@school.edu' });
      const res = await remove(adviser.id, { confirm: true });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        deleted: true,
        role: 'adviser',
        classRecords: 0,
        students: 0,
      });
      expect(await userExists(adviser.id)).toBe(false);
    });

    it('refuses an adviser with class records until the second confirmation, then deletes the data', async () => {
      const adviser = await insertUser(pool, { role: 'adviser' });
      const termId = await insertTerm(pool);
      const sectionId = await insertSection(pool, {
        code: 'BSIT-3A',
        adviserId: adviser.id,
        termId,
      });
      const record = await insertStudent(pool, { sectionId, termId, lastName: 'Cruz' });
      await insertPrediction(pool, record, { riskLevel: 'At-Risk' });
      await pool.query(
        `INSERT INTO interventions (student_id, adviser_id, type, notes, status)
         VALUES ($1, $2, 'Peer tutoring', 'Keep this private', 'open')`,
        [record.id, adviser.id],
      );

      const refused = await remove(adviser.id, { confirm: true });
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('CONFIRM_CLASS_RECORDS');
      expect(refused.body.error.message).toMatch(/1 class record/);
      expect(refused.body.error.message).toMatch(/1 student/);
      expect(await userExists(adviser.id)).toBe(true);
      expect((await pool.query('SELECT id FROM students')).rows).toHaveLength(1);

      const res = await remove(adviser.id, { confirm: true, confirmClassRecords: true });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        deleted: true,
        role: 'adviser',
        classRecords: 1,
        students: 1,
      });
      expect(await userExists(adviser.id)).toBe(false);
      expect((await pool.query('SELECT id FROM sections')).rows).toHaveLength(0);
      expect((await pool.query('SELECT id FROM students')).rows).toHaveLength(0);
      expect((await pool.query('SELECT id FROM student_records')).rows).toHaveLength(0);
      expect((await pool.query('SELECT id FROM predictions')).rows).toHaveLength(0);
      expect((await pool.query('SELECT id FROM interventions')).rows).toHaveLength(0);
    });

    it('refuses a missing confirmation and does not delete', async () => {
      const adviser = await insertUser(pool, { role: 'adviser' });
      const missing = await remove(adviser.id, {});
      expect(missing.status).toBe(400);
      expect(missing.body.error.code).toBe('VALIDATION');
      const notTrue = await remove(adviser.id, { confirm: false });
      expect(notTrue.status).toBe(400);
      expect(await userExists(adviser.id)).toBe(true);
    });

    it('cannot delete their own account', async () => {
      await insertUser(pool, { role: 'admin', email: 'other-admin@school.edu' });
      const res = await remove(admin.id, { confirm: true });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SELF_LOCKOUT');
      expect(await userExists(admin.id)).toBe(true);
    });

    it('cannot delete the last active administrator', async () => {
      const res = await remove(admin.id, { confirm: true });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('LAST_ADMIN');
      expect(await userExists(admin.id)).toBe(true);
    });

    it('may delete another administrator when one would remain', async () => {
      const other = await insertUser(pool, { role: 'admin', email: 'other-admin@school.edu' });
      const res = await remove(other.id, { confirm: true });
      expect(res.status).toBe(200);
      expect(await userExists(other.id)).toBe(false);
      expect(await userExists(admin.id)).toBe(true);
    });

    it('ends the deleted person’s sessions', async () => {
      const adviser = await insertUser(pool, { role: 'adviser' });
      const adviserClient = await loggedInClient(app, adviser);
      expect((await remove(adviser.id, { confirm: true })).status).toBe(200);
      expect((await adviserClient.get('/api/me')).status).toBe(401);
    });

    it('records the delete in the audit log with counts only', async () => {
      const adviser = await insertUser(pool, {
        role: 'adviser',
        email: 'named@school.edu',
        fullName: 'Nina Named',
      });
      const termId = await insertTerm(pool);
      const sectionId = await insertSection(pool, {
        code: 'BSIT-3A',
        adviserId: adviser.id,
        termId,
      });
      await insertStudent(pool, { sectionId, termId, lastName: 'Secret' });

      await remove(adviser.id, { confirm: true, confirmClassRecords: true });
      const rows = await auditDeletes();
      expect(rows).toEqual([
        {
          user_id: admin.id,
          action: 'user.delete',
          entity: 'user',
          entity_id: String(adviser.id),
          details: { role: 'adviser', classRecords: 1, students: 1 },
        },
      ]);
      expect(JSON.stringify(rows)).not.toMatch(/Nina|Secret|named@/i);
    });

    it('answers 404 for a user that does not exist', async () => {
      expect((await remove(99999, { confirm: true })).status).toBe(404);
    });
  });
});
