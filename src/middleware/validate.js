// Checks a request body against a zod schema. On failure it throws the standard
// 400 error, with one message per field so the page can show it next to the input.

import { AppError } from './errors.js';

export function parseBody(schema, body) {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;

  const fields = {};
  for (const issue of result.error.issues) {
    const name = issue.path.join('.') || '_form';
    fields[name] ??= issue.message;
  }
  throw new AppError(400, 'VALIDATION', 'Check the fields marked below.', fields);
}
