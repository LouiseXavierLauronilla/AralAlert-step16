import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../../src/middleware/errors.js';
import { parseBody } from '../../src/middleware/validate.js';

const schema = z.object({
  email: z.string({ error: 'Enter your email.' }).trim().min(1, 'Enter your email.'),
  age: z.number({ error: 'Age must be a number.' }).int('Age must be a whole number.'),
  address: z.object({ city: z.string({ error: 'Enter a city.' }) }),
});

function failure(body) {
  try {
    parseBody(schema, body);
  } catch (err) {
    return err;
  }
  throw new Error('parseBody did not throw');
}

describe('parseBody', () => {
  it('returns the cleaned data when it is valid', () => {
    const data = parseBody(schema, {
      email: '  a@b.c ',
      age: 20,
      address: { city: 'Manila' },
      extra: 1,
    });
    expect(data).toEqual({ email: 'a@b.c', age: 20, address: { city: 'Manila' } });
  });

  it('throws a 400 VALIDATION error with one message per field', () => {
    const err = failure({ email: '', age: 'old', address: { city: 5 } });
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(400);
    expect(err.code).toBe('VALIDATION');
    expect(err.fields).toEqual({
      email: 'Enter your email.',
      age: 'Age must be a number.',
      'address.city': 'Enter a city.',
    });
  });

  it('keeps the first message when a field has several problems', () => {
    expect(failure({ email: 'a', age: 1.5, address: { city: 'x' } }).fields).toEqual({
      age: 'Age must be a whole number.',
    });
  });

  it('treats a missing body like an empty one, so every missing field is listed', () => {
    expect(Object.keys(failure(undefined).fields)).toEqual(['email', 'age', 'address']);
  });
});
