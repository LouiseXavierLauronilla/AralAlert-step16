import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertSection, insertStudent, insertTerm } from '../helpers/adviser.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';

describe.skipIf(!hasTestDb)('admin: student accounts and their class record', () => {
  let pool;
  let app;
  let admin;
  let client; // signed in as admin
  let termId;
  let sectionId;
  let juan; // { id, no }

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
    admin = await insertUser(pool, { role: 'admin' });
    client = await loggedInClient(app, admin);
    termId = await insertTerm(pool);
    sectionId = await insertSection(pool, { code: 'BSIT-3A', adviserId: null, termId });
    juan = await student('Dela Cruz');
  });

  async function student(lastName, where = { sectionId, termId }) {
    const { id } = await insertStudent(pool, { ...where, lastName });
    const { rows } = await pool.query('SELECT student_no FROM students WHERE id = $1', [id]);
    return { id, no: rows[0].student_no };
  }
  const linkOf = async (studentId) =>
    (await pool.query('SELECT user_id FROM students WHERE id = $1', [studentId])).rows[0].user_id;
  const userCount = async () => (await pool.query('SELECT count(*) AS n FROM users')).rows[0].n;
  const create = (body) =>
    client.post('/api/admin/users', {
      email: 'juan@school.edu',
      role: 'student',
      studentNo: juan.no,
      ...body,
    });
  const patch = (id, body) => client.patch(`/api/admin/users/${id}`, body);
  const lookup = (studentNo, userId) =>
    client.get(
      `/api/admin/students/lookup?${new URLSearchParams({ studentNo, ...(userId && { userId }) })}`,
    );
  const lastAudit = async (action) =>
    (
      await pool.query(
        'SELECT details FROM audit_logs WHERE action = $1 ORDER BY id DESC LIMIT 1',
        [action],
      )
    ).rows[0]?.details;

  describe('the preview lookup', () => {
    it('is for admins only', async () => {
      expect((await (await newClient(app)).get('/api/admin/students/lookup')).status).toBe(401);
      const adviser = await loggedInClient(app, await insertUser(pool, { role: 'adviser' }));
      expect((await adviser.get('/api/admin/students/lookup')).status).toBe(403);
    });

    it('gives the name and section for an exact number, or a pasted worklist line', async () => {
      const expected = { studentNo: juan.no, fullName: 'Ana Dela Cruz', sectionCode: 'BSIT-3A' };
      expect((await lookup(juan.no)).body.student).toEqual(expected);
      expect((await lookup(`  ${juan.no} · BSIT-3A `)).body.student).toEqual(expected);
    });

    it('refuses a section that does not match the record', async () => {
      const res = await lookup(`${juan.no} · BSIT-3B`);
      expect(res.status).toBe(409);
      expect(res.body.error.fields.studentNo).toBe(`${juan.no} is in BSIT-3A, not BSIT-3B.`);
    });

    it('does not match part of a number, so names cannot be browsed', async () => {
      const res = await lookup(juan.no.slice(0, -1));
      expect(res.status).toBe(404);
      expect(res.body.error.fields.studentNo).toBe(
        'No student has that number. Ask the adviser to import the class list first.',
      );
      expect((await lookup('%')).status).toBe(404);
    });

    it('tells the admin to type just the number when a pasted line is not understood', async () => {
      const hint = 'No student has that number. Type just the number, like 2024-0001.';
      for (const line of [`${juan.no} - BSIT-3A`, `${juan.no} BSIT-3A`, `${juan.no} / BSIT-3A`]) {
        const res = await lookup(line);
        expect(res.status, line).toBe(404);
        expect(res.body.error.code).toBe('STUDENT_NOT_FOUND');
        expect(res.body.error.fields.studentNo, line).toBe(hint);
      }
    });

    it('keeps the plain message for a number that is simply not in the data', async () => {
      const plain = 'No student has that number. Ask the adviser to import the class list first.';
      for (const text of ['0000-0000', '0000-0000 · BSIT-3A']) {
        expect((await lookup(text)).body.error.fields.studentNo, text).toBe(plain);
      }
    });

    it('gives the same hint when a pasted line is used to create an account', async () => {
      const res = await create({ studentNo: `${juan.no} - BSIT-3A` });
      expect(res.status).toBe(404);
      expect(res.body.error.fields.studentNo).toContain('Type just the number, like 2024-0001.');
      expect(await userCount()).toBe(1); // only the admin
    });

    it('refuses a student who has no section in the current term', async () => {
      const old = await insertTerm(pool, { schoolYear: '2025-2026', isCurrent: false });
      const oldSection = await insertSection(pool, {
        code: 'OLD-1A',
        adviserId: null,
        termId: old,
      });
      const past = await student('Past', { sectionId: oldSection, termId: old });
      const res = await lookup(past.no);
      expect(res.status).toBe(409);
      expect(res.body.error.fields.studentNo).toBe(
        'This student is not enrolled in a section this term.',
      );
    });

    it('allows the account that is already linked to the student', async () => {
      const { body } = await create();
      expect((await lookup(juan.no, body.user.id)).status).toBe(200);
    });

    describe('speed limit', () => {
      const LIMIT = 3;
      let limitedApp;
      let limited; // an admin on an app that allows only LIMIT lookups a minute
      const lookupAs = (who, studentNo) =>
        who.get(`/api/admin/students/lookup?${new URLSearchParams({ studentNo })}`);

      beforeEach(async () => {
        limitedApp = createTestApp(pool, {
          loginRateLimit: { limit: 1000 },
          lookupRateLimit: { limit: LIMIT },
        });
        limited = await loggedInClient(limitedApp, admin);
      });

      it('stops one admin who steps through real numbers, not only wrong ones', async () => {
        const second = await student('Reyes');
        const third = await student('Santos');
        for (const one of [juan, second, third]) {
          expect((await lookupAs(limited, one.no)).status).toBe(200);
        }
        const res = await lookupAs(limited, juan.no);
        expect(res.status).toBe(429);
        expect(res.body.error.code).toBe('TOO_MANY_LOOKUPS');
        expect(res.body.error.message).toBe('Too many lookups. Wait a minute, then try again.');
        expect(JSON.stringify(res.body)).not.toContain('Dela Cruz');
      });

      it('counts wrong numbers too', async () => {
        for (let i = 0; i < LIMIT; i++) {
          expect((await lookupAs(limited, `0000-000${i}`)).status).toBe(404);
        }
        expect((await lookupAs(limited, juan.no)).status).toBe(429);
      });

      it('counts each admin separately, even from the same address', async () => {
        for (let i = 0; i < LIMIT; i++) await lookupAs(limited, juan.no);
        expect((await lookupAs(limited, juan.no)).status).toBe(429);

        const other = await loggedInClient(limitedApp, await insertUser(pool, { role: 'admin' }));
        expect((await lookupAs(other, juan.no)).status).toBe(200);
      });

      it('leaves the rest of the admin pages alone', async () => {
        for (let i = 0; i <= LIMIT; i++) await lookupAs(limited, juan.no);
        expect((await limited.get('/api/admin/users')).status).toBe(200);
        expect((await limited.get('/api/admin/overview')).status).toBe(200);
      });

      it('allows ordinary use by default', async () => {
        for (let i = 0; i < 10; i++) expect((await lookup(juan.no)).status).toBe(200);
      });
    });
  });

  describe('creating an account', () => {
    it('needs a student number for a student', async () => {
      const res = await create({ studentNo: '' });
      expect(res.status).toBe(400);
      expect(res.body.error.fields.studentNo).toBe('Enter the student number.');
    });

    it('takes the name from the class record and links the two', async () => {
      const res = await create({ fullName: 'Somebody Else', studentNo: `${juan.no} · BSIT-3A` });
      expect(res.status).toBe(201);
      expect(res.body.user.fullName).toBe('Ana Dela Cruz');
      expect(await linkOf(juan.id)).toBe(res.body.user.id);
      expect(await lastAudit('user.create')).toEqual({ role: 'student', studentNo: juan.no });
    });

    it('ignores a student number for other roles', async () => {
      const res = await create({ role: 'adviser', fullName: 'Maria Santos' });
      expect(res.status).toBe(201);
      expect(await linkOf(juan.id)).toBeNull();
    });

    it.each([
      ['active', true, 'Use Reset password on that account.'],
      ['deactivated', false, 'Reactivate it instead.'],
    ])('refuses a second account while the first is %s', async (_name, active, advice) => {
      const { body } = await create();
      if (!active) await patch(body.user.id, { isActive: false });
      const before = await userCount();

      const res = await create({ email: 'second@school.edu' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('STUDENT_HAS_ACCOUNT');
      expect(res.body.error.fields.studentNo).toBe(
        `This student already has an account (juan@school.edu). ${advice}`,
      );
      expect(await userCount()).toBe(before);
      expect(await linkOf(juan.id)).toBe(body.user.id);
    });

    it('creates nothing when the number is unknown', async () => {
      const before = await userCount();
      expect((await create({ studentNo: '0000-0000' })).status).toBe(404);
      expect(await userCount()).toBe(before);
    });

    it('leaves the record unlinked when the email is taken', async () => {
      await insertUser(pool, { email: 'juan@school.edu' });
      const res = await create();
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_TAKEN');
      expect(await linkOf(juan.id)).toBeNull();
    });

    it('lets only one of two requests at the same moment succeed', async () => {
      const before = await userCount();
      const replies = await Promise.all([
        create({ email: 'first@school.edu' }),
        create({ email: 'second@school.edu' }),
      ]);
      expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await userCount()).toBe(before + 1);
      expect(await linkOf(juan.id)).toBe(replies.find((r) => r.status === 201).body.user.id);
    });
  });

  describe('editing an account', () => {
    const account = (role, fullName = 'Typed Name') =>
      insertUser(pool, { role, fullName, email: 'old@school.edu' });
    const nameOf = async (id) =>
      (await pool.query('SELECT full_name FROM users WHERE id = $1', [id])).rows[0].full_name;

    it('needs a student number to turn an account into a student', async () => {
      const other = await account('adviser');
      const res = await patch(other.id, { role: 'student' });
      expect(res.status).toBe(400);
      expect(res.body.error.fields.studentNo).toBe('Enter the student number.');

      const done = await patch(other.id, { role: 'student', studentNo: juan.no });
      expect(done.status).toBe(200);
      expect(done.body.user).toMatchObject({ role: 'student', fullName: 'Ana Dela Cruz' });
      expect(await linkOf(juan.id)).toBe(other.id);
      expect(await lastAudit('user.update')).toMatchObject({ studentNo: juan.no });
    });

    it('links an existing student account, and keeps working before that', async () => {
      const old = await account('student');
      expect((await patch(old.id, { fullName: 'New Typed Name' })).status).toBe(200);
      expect(await nameOf(old.id)).toBe('New Typed Name');

      expect((await patch(old.id, { studentNo: juan.no })).status).toBe(200);
      expect(await linkOf(juan.id)).toBe(old.id);
      expect(await nameOf(old.id)).toBe('Ana Dela Cruz');
      expect(await lastAudit('user.update')).toEqual({
        fields: ['fullName', 'studentNo'],
        studentNo: juan.no,
      });
    });

    it('ignores a typed name once the account is linked', async () => {
      const { body } = await create();
      await patch(body.user.id, { fullName: 'Somebody Else', studentNo: juan.no });
      expect(await nameOf(body.user.id)).toBe('Ana Dela Cruz');
    });

    it('saves other changes for a linked student who has left the current term', async () => {
      const { body } = await create();
      await pool.query('UPDATE students SET section_id = NULL WHERE id = $1', [juan.id]);
      const res = await patch(body.user.id, { email: 'new@school.edu', studentNo: juan.no });
      expect(res.status).toBe(200);
      expect(await linkOf(juan.id)).toBe(body.user.id);
    });

    it('moves the link when the number is corrected', async () => {
      const { body } = await create();
      const other = await student('Reyes');
      expect((await patch(body.user.id, { studentNo: other.no })).status).toBe(200);
      expect(await linkOf(juan.id)).toBeNull();
      expect(await linkOf(other.id)).toBe(body.user.id);
      expect(await nameOf(body.user.id)).toBe('Ana Reyes');
    });

    it('keeps the old link when the new number is refused', async () => {
      const { body } = await create();
      expect((await patch(body.user.id, { studentNo: '0000-0000' })).status).toBe(404);
      expect(await linkOf(juan.id)).toBe(body.user.id);
    });

    it('unlinks the record when the account stops being a student', async () => {
      const { body } = await create();
      expect((await patch(body.user.id, { role: 'adviser' })).status).toBe(200);
      expect(await linkOf(juan.id)).toBeNull();
    });

    it('keeps the link when the account is deactivated', async () => {
      const { body } = await create();
      await patch(body.user.id, { isActive: false });
      expect(await linkOf(juan.id)).toBe(body.user.id);
    });
  });

  it('shows the linked student in the user list', async () => {
    await create();
    await insertUser(pool, { role: 'student', fullName: 'Zed Unlinked' });
    const { users } = (await client.get('/api/admin/users?role=student')).body;
    expect(users.map((u) => [u.fullName, u.linkedStudent])).toEqual([
      ['Ana Dela Cruz', { studentNo: juan.no, sectionCode: 'BSIT-3A' }],
      ['Zed Unlinked', null],
    ]);
  });
});
