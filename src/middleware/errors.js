// One error shape for the whole API: { error: { code, message, fields } }.

import { PUBLIC_DIR } from '../paths.js';

export class AppError extends Error {
  // details: extra data for the page, such as the list of bad CSV rows.
  constructor(status, code, message, fields = {}, details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}

export function apiNotFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', 'This API route does not exist.'));
}

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err.type === 'entity.parse.failed') {
    return new AppError(400, 'BAD_JSON', 'The request body is not valid JSON.');
  }
  if (err.type === 'entity.too.large') {
    return new AppError(413, 'TOO_LARGE', 'The request body is too large.');
  }
  return new AppError(500, 'INTERNAL', 'Something went wrong on our side.');
}

const ERROR_PAGES = { 403: '403.html', 404: '404.html' };

// Express recognises error handlers by their four arguments, so `next` stays.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const appError = toAppError(err);
  if (appError.status >= 500) console.error(err);

  if (req.originalUrl.startsWith('/api/') || req.originalUrl === '/api') {
    res.status(appError.status).json({
      error: {
        code: appError.code,
        message: appError.message,
        fields: appError.fields,
        ...(appError.details === undefined ? {} : { details: appError.details }),
      },
    });
    return;
  }

  const page = ERROR_PAGES[appError.status];
  if (page) {
    res.status(appError.status).sendFile(page, { root: PUBLIC_DIR });
  } else {
    res.status(appError.status).type('text').send(appError.message);
  }
}
