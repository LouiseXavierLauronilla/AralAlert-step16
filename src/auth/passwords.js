// Password hashing and the rules a new password must follow.
//
// bcrypt only looks at the first 72 bytes, so longer passwords are refused
// instead of being quietly cut short.

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_BYTES = 72;

// Returns a message for the user, or null when the password is acceptable.
export function checkPasswordRules(password, { email } = {}) {
  if (typeof password !== 'string' || password.length === 0) return 'Enter a password.';
  if (password.trim().length === 0) return 'The password cannot be only spaces.';
  if ([...password].length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return `This password is too long (${PASSWORD_MAX_BYTES} bytes at most; accented letters and emoji count as more than one).`;
  }
  if (email && password.toLowerCase() === email.toLowerCase()) {
    return 'The password cannot be your email address.';
  }
  return null;
}

// No I, O, l, 0 or 1, so a temporary password can be read out or copied by hand.
const TEMPORARY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const TEMPORARY_LENGTH = 12;

// For new accounts and resets: random, shown once, and must be changed at first sign-in.
export function generateTemporaryPassword() {
  let password = '';
  for (let i = 0; i < TEMPORARY_LENGTH; i++) {
    password += TEMPORARY_ALPHABET[crypto.randomInt(TEMPORARY_ALPHABET.length)];
  }
  return password;
}

export function createPasswordService({ cost }) {
  let dummy;

  return {
    hash: (password) => bcrypt.hash(password, cost),

    async verify(password, hash) {
      if (!hash) return false;
      try {
        return await bcrypt.compare(password, hash);
      } catch {
        return false;
      }
    },

    // A real hash of a password nobody knows. Logging in with an email we do not
    // have still checks against it, so the reply takes as long as for a real account.
    dummyHash() {
      dummy ??= bcrypt.hash(crypto.randomBytes(16).toString('hex'), cost);
      return dummy;
    },
  };
}
