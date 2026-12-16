// Admin: list, create and edit accounts, deactivate them, reset passwords, delete them.
// Passwords are never chosen by the admin. The system makes a temporary one,
// shows it once, and the person must replace it at first sign-in.

import { Router } from 'express';
import { z } from 'zod';
import { generateTemporaryPassword } from '../../../auth/passwords.js';
import { ROLES } from '../../../auth/roles.js';
import { withTransaction } from '../../../db.js';
import { AppError } from '../../../middleware/errors.js';
import { requestLimiter } from '../../../middleware/rate-limit.js';
import { parseBody } from '../../../middleware/validate.js';
import {
  findLinkableStudent,
  linkStudent,
  linkedRecord,
  linkedStudentsFor,
  readStudentNo,
  unlinkStudent,
} from '../../../services/student-accounts.js';
import { deleteUser, getDeleteCheck } from '../../../services/user-delete.js';
import { createUsersService, toAdminUser } from '../../../services/users.js';

const emailField = z
  .string({ error: 'Enter the email address.' })
  .trim()
  .toLowerCase()
  .max(254, 'This email address is too long.')
  .pipe(z.email({ error: 'Enter a valid email address.' }));
const fullNameField = z
  .string({ error: 'Enter the full name.' })
  .trim()
  .min(1, 'Enter the full name.')
  .max(100, 'Use 100 characters or fewer.');
const roleField = z.enum(ROLES, { error: 'Choose a role.' });

const studentNoField = z
  .string({ error: 'Enter the student number.' })
  .trim()
  .min(1, 'Enter the student number.')
  .max(100, 'Use 100 characters or fewer.');

const createSchema = z.object({ email: emailField, fullName: fullNameField, role: roleField });
// A student's name comes from the class record, so a typed one is not read at all.
const createStudentSchema = z.object({
  email: emailField,
  role: roleField,
  studentNo: studentNoField,
});

const updateSchema = z.object({
  email: emailField.optional(),
  fullName: fullNameField.optional(),
  role: roleField.optional(),
  isActive: z.boolean({ error: 'Must be true or false.' }).optional(),
  resetPassword: z.boolean({ error: 'Must be true or false.' }).optional(),
  studentNo: studentNoField.optional(),
});

const lookupSchema = z.object({
  studentNo: studentNoField,
  userId: z.coerce.number().int().positive().optional(),
});

const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: roleField.optional(),
});

const deleteSchema = z.object({
  confirm: z.literal(true, { error: 'Confirm this delete.' }),
  confirmClassRecords: z.boolean({ error: 'Must be true or false.' }).optional(),
});

const MAX_ID = 2_147_483_647; // the largest value an integer column holds

function parseId(text) {
  const id = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isSafeInteger(id) || id < 1 || id > MAX_ID) {
    throw new AppError(404, 'NOT_FOUND', 'User not found.');
  }
  return id;
}

function emailTakenError() {
  return new AppError(
    409,
    'EMAIL_TAKEN',
    'That email address is already used by another account.',
    {
      email: 'This email address is already used by another account.',
    },
  );
}

const isEmailTaken = (err) => err.code === '23505' && err.constraint === 'users_email_lower_key';

export function createAdminUsersRouter({ pool, users, passwords, audit, lookupRateLimit }) {
  const router = Router();

  // Every lookup counts, not only wrong ones: an admin who steps through real numbers
  // would read a name each time. An admin typing one number at a time never gets near it.
  const lookupLimiter = requestLimiter({
    ...lookupRateLimit,
    code: 'TOO_MANY_LOOKUPS',
    message: 'Too many lookups. Wait a minute, then try again.',
  });

  // The preview shown before an account is linked to a student.
  router.get('/students/lookup', lookupLimiter, async (req, res) => {
    const { studentNo, userId } = parseBody(lookupSchema, req.query);
    const found = await findLinkableStudent(pool, studentNo, { userId });
    res.json({
      student: {
        studentNo: found.studentNo,
        fullName: found.fullName,
        sectionCode: found.sectionCode,
      },
    });
  });

  router.get('/users', async (req, res) => {
    const { q, role } = parseBody(listQuerySchema, req.query);
    const list = await users.list({ q: q || undefined, role });
    const linked = await linkedStudentsFor(
      pool,
      list.map((u) => u.id),
    );
    res.json({
      users: list.map((u) => ({ ...toAdminUser(u), linkedStudent: linked.get(u.id) ?? null })),
    });
  });

  router.post('/users', async (req, res) => {
    const isStudent = req.body?.role === 'student';
    const { email, fullName, role, studentNo } = parseBody(
      isStudent ? createStudentSchema : createSchema,
      req.body,
    );
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await passwords.hash(temporaryPassword);
    let user;
    let student;
    try {
      // The account and its link are saved together, or neither is.
      user = await withTransaction(pool, async (db) => {
        if (isStudent) student = await findLinkableStudent(db, studentNo, { lock: true });
        const created = await createUsersService(db).create({
          email,
          fullName: student?.fullName ?? fullName,
          role,
          passwordHash,
        });
        if (student) await linkStudent(db, student.id, created.id);
        return created;
      });
    } catch (err) {
      throw isEmailTaken(err) ? emailTakenError() : err;
    }
    await audit.record({
      userId: req.user.id,
      action: 'user.create',
      entity: 'user',
      entityId: user.id,
      details: { role, ...(student && { studentNo: student.studentNo }) },
      ip: req.ip,
    });
    res.status(201).json({ user: toAdminUser(user), temporaryPassword });
  });

  router.patch('/users/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const body = parseBody(updateSchema, req.body);

    const wantsChange =
      ['email', 'fullName', 'role', 'isActive', 'studentNo'].some(
        (key) => body[key] !== undefined,
      ) || body.resetPassword === true;
    if (!wantsChange) {
      throw new AppError(400, 'VALIDATION', 'There is nothing to change.', {
        _form: 'Change at least one field.',
      });
    }

    const before = await users.findById(id);
    if (!before) throw new AppError(404, 'NOT_FOUND', 'User not found.');

    // An admin who deactivates or demotes themselves could leave nobody able to manage accounts.
    const roleChanges = body.role !== undefined && body.role !== before.role;
    if (id === req.user.id && (roleChanges || body.isActive === false)) {
      throw new AppError(
        409,
        'SELF_LOCKOUT',
        'You cannot deactivate your own account or change your own role.',
      );
    }
    if (id === req.user.id && body.resetPassword === true) {
      throw new AppError(409, 'SELF_LOCKOUT', 'Use Change password to change your own password.');
    }

    const role = body.role ?? before.role;
    const changes = { ...body };
    let newLink; // the student record this save links the account to
    let after;
    try {
      after = await withTransaction(pool, async (db) => {
        if (role === 'student') {
          const current = await linkedRecord(db, id);
          const typed = body.studentNo && readStudentNo(body.studentNo).studentNo;
          if (typed && typed !== current?.studentNo) {
            newLink = await findLinkableStudent(db, body.studentNo, { userId: id, lock: true });
            changes.fullName = newLink.fullName;
          } else if (current) {
            delete changes.fullName; // a linked account keeps the name on the class record
          } else if (before.role !== 'student') {
            throw new AppError(400, 'VALIDATION', 'Check the fields marked below.', {
              studentNo: 'Enter the student number.',
            });
          }
        } else if (before.role === 'student') {
          await unlinkStudent(db, id);
        }

        const updated = await createUsersService(db).update(id, changes);
        if (newLink) {
          await unlinkStudent(db, id);
          await linkStudent(db, newLink.id, id);
        }
        return updated;
      });
    } catch (err) {
      throw isEmailTaken(err) ? emailTakenError() : err;
    }

    const entry = (action, details) =>
      audit.record({
        userId: req.user.id,
        action,
        entity: 'user',
        entityId: id,
        details,
        ip: req.ip,
      });

    const changedFields = ['fullName', 'email', 'role'].filter(
      (key) => changes[key] !== undefined && changes[key] !== before[key],
    );
    if (newLink) changedFields.push('studentNo');
    if (changedFields.length > 0) {
      await entry('user.update', {
        fields: changedFields,
        ...(roleChanges && { role: { from: before.role, to: after.role } }),
        ...(newLink && { studentNo: newLink.studentNo }),
      });
    }

    if (body.isActive !== undefined && body.isActive !== before.isActive) {
      if (!body.isActive) await users.revokeSessions(id);
      await entry(body.isActive ? 'user.reactivate' : 'user.deactivate');
    }

    let temporaryPassword;
    if (body.resetPassword === true) {
      temporaryPassword = generateTemporaryPassword();
      await users.setPassword(id, await passwords.hash(temporaryPassword), {
        mustChangePassword: true,
      });
      await users.revokeSessions(id);
      after = await users.findById(id);
      await entry('user.reset_password');
    }

    res.json({ user: toAdminUser(after), ...(temporaryPassword && { temporaryPassword }) });
  });

  router.get('/users/:id/delete-check', async (req, res) => {
    const impact = await getDeleteCheck(pool, parseId(req.params.id));
    if (!impact) throw new AppError(404, 'NOT_FOUND', 'User not found.');
    res.json(impact);
  });

  router.delete('/users/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const { confirmClassRecords } = parseBody(deleteSchema, req.body);
    const impact = await deleteUser(pool, {
      actorId: req.user.id,
      id,
      confirmClassRecords: confirmClassRecords === true,
    });
    await audit.record({
      userId: req.user.id,
      action: 'user.delete',
      entity: 'user',
      entityId: id,
      details: {
        role: impact.role,
        classRecords: impact.classRecords,
        students: impact.students,
      },
      ip: req.ip,
    });
    res.json({ deleted: true, ...impact });
  });

  return router;
}
