import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  checkPasswordRules,
  createPasswordService,
  generateTemporaryPassword,
} from '../../src/auth/passwords.js';

const passwords = createPasswordService({ cost: 4 });

describe('password hashing', () => {
  it('accepts the right password and rejects a wrong one', async () => {
    const hash = await passwords.hash('correct horse battery');
    expect(await passwords.verify('correct horse battery', hash)).toBe(true);
    expect(await passwords.verify('correct horse batterY', hash)).toBe(false);
  });

  it('never stores the password itself, and salts every hash differently', async () => {
    const a = await passwords.hash('correct horse battery');
    const b = await passwords.hash('correct horse battery');
    expect(a).not.toContain('correct horse');
    expect(a).not.toBe(b);
  });

  it('rejects an empty or missing hash instead of throwing', async () => {
    expect(await passwords.verify('anything', '')).toBe(false);
    expect(await passwords.verify('anything', null)).toBe(false);
  });

  it('takes about as long to refuse an unknown account as a known one (dummy hash)', async () => {
    const dummy = await passwords.dummyHash();
    expect(dummy).toMatch(/^\$2[aby]\$04\$/);
    expect(await passwords.verify('whatever', dummy)).toBe(false);
  });

  it('uses the cost it was given', async () => {
    const hash = await createPasswordService({ cost: 5 }).hash('correct horse battery');
    expect(hash).toMatch(/^\$2[aby]\$05\$/);
  });
});

describe('checkPasswordRules', () => {
  it('has the limits the plan promises', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(PASSWORD_MAX_BYTES).toBe(72);
  });

  it('accepts a 10 character password', () => {
    expect(checkPasswordRules('abcdefghij')).toBeNull();
  });

  it('rejects 9 characters', () => {
    expect(checkPasswordRules('abcdefghi')).toMatch(/at least 10/);
  });

  it('rejects a password that is only spaces', () => {
    expect(checkPasswordRules(' '.repeat(12))).toMatch(/spaces/);
  });

  it('accepts exactly 72 bytes and rejects 73', () => {
    expect(checkPasswordRules('a'.repeat(72))).toBeNull();
    expect(checkPasswordRules('a'.repeat(73))).toMatch(/too long/);
  });

  it('counts bytes, not characters, because bcrypt ignores everything after byte 72', () => {
    // 37 characters but 74 bytes
    expect(checkPasswordRules('é'.repeat(37))).toMatch(/too long/);
  });

  it('rejects the email address as a password', () => {
    expect(checkPasswordRules('leo@school.edu', { email: 'Leo@School.edu' })).toMatch(/email/);
  });

  it('rejects values that are not text', () => {
    expect(checkPasswordRules(undefined)).toMatch(/Enter a password/);
    expect(checkPasswordRules(12345678901)).toMatch(/Enter a password/);
  });
});

describe('generateTemporaryPassword', () => {
  it('makes 12 characters that follow the password rules', () => {
    const password = generateTemporaryPassword();
    expect(password).toHaveLength(12);
    expect(checkPasswordRules(password)).toBeNull();
  });

  it('leaves out look-alike characters so it can be read out loud or copied by hand', () => {
    const many = Array.from({ length: 200 }, generateTemporaryPassword).join('');
    expect(many).toMatch(/^[A-HJ-NP-Za-km-z2-9]+$/);
  });

  it('never repeats', () => {
    const batch = new Set(Array.from({ length: 500 }, generateTemporaryPassword));
    expect(batch.size).toBe(500);
  });
});
