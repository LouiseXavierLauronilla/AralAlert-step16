// Admin: list, create and edit accounts, deactivate them, reset passwords.
// Passwords are never chosen by the admin. The system makes a temporary one,
// shows it once, and the person must replace it at first sign-in.

import { Router } from 'express';
import { z } from 'zod';
import { generateTemporaryPassword } from '../../../auth/passwords.js';
import { ROLES } from '../../../auth/roles.js';
import { AppError } from '../../../middleware/errors.js';
import { parseBody } from '../../../middleware/validate.js';
import { toAdminUser } from '../../../services/users.js';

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

const createSchema = z.object({ email: emailField, fullName: fullNameField, role: roleField });

const updateSchema = z.object({
  email: emailField.optional(),
  fullName: fullNameField.optional(),
  role: roleField.optional(),
  isActive: z.boolean({ error: 'Must be true or false.' }).optional(),
  resetPassword: z.boolean({ error: 'Must be true or false.' }).optional(),
});

const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: roleField.optional(),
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

export function createAdminUsersRouter({ users, passwords, audit }) {
  const router = Router();

  router.get('/users', async (req, res) => {
    const { q, role } = parseBody(listQuerySchema, req.query);
    const list = await users.list({ q: q || undefined, role });
    res.json({ users: list.map(toAdminUser) });
  });

  router.post('/users', async (req, res) => {
    const { email, fullName, role } = parseBody(createSchema, req.body);
    const temporaryPassword = generateTemporaryPassword();
    let user;
    try {
      user = await users.create({
        email,
        fullName,
        role,
        passwordHash: await passwords.hash(temporaryPassword),
      });
    } catch (err) {
      throw isEmailTaken(err) ? emailTakenError() : err;
    }
    await audit.record({
      userId: req.user.id,
      action: 'user.create',
      entity: 'user',
      entityId: user.id,
      details: { role },
      ip: req.ip,
    });
    res.status(201).json({ user: toAdminUser(user), temporaryPassword });
  });

  router.patch('/users/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const body = parseBody(updateSchema, req.body);

    const wantsChange =
      ['email', 'fullName', 'role', 'isActive'].some((key) => body[key] !== undefined) ||
      body.resetPassword === true;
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

    let after;
    try {
      after = await users.update(id, body);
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
      (key) => body[key] !== undefined && body[key] !== before[key],
    );
    if (changedFields.length > 0) {
      await entry('user.update', {
        fields: changedFields,
        ...(roleChanges && { role: { from: before.role, to: after.role } }),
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

  return router;
}
