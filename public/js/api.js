// Talks to our JSON API. Adds the CSRF header, turns error replies into
// ApiError objects the forms can show, and handles the two cases every page
// would otherwise repeat: signed out (401) and "choose a new password" (403).

export class ApiError extends Error {
  constructor(status, { code = 'UNKNOWN', message, fields = {}, details } = {}) {
    super(message || 'Something went wrong. Try again.');
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details; // extra data some errors carry, such as the bad CSV rows
  }
}

let csrfToken = null;

// The login and change-password replies hand over a fresh token for the new session.
export function setCsrfToken(token) {
  csrfToken = token;
}

async function currentCsrfToken() {
  if (!csrfToken) {
    const res = await fetch('/api/csrf-token', { credentials: 'same-origin' });
    csrfToken = (await res.json()).csrfToken;
  }
  return csrfToken;
}

// A page that is waiting to leave should not carry on and show an error.
const neverResolves = () => new Promise(() => {});

async function request(method, url, body, { redirectOn401 = true, retryCsrf = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRF-Token'] = await currentCsrfToken();
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, {
      code: 'NETWORK',
      message: 'Cannot reach the server. Check your connection and try again.',
    });
  }

  if (res.status === 204) return null;
  let data = null;
  try {
    data = await res.json();
  } catch {
    // Not JSON (for example a proxy error page): handled below with a generic message.
  }
  if (res.ok) return data;

  const error = data?.error ?? {};
  if (error.code === 'CSRF_INVALID' && retryCsrf && method !== 'GET') {
    csrfToken = null; // the session was replaced; get a new token and try once more
    return request(method, url, body, { redirectOn401, retryCsrf: false });
  }
  if (res.status === 401 && redirectOn401) {
    location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
    return neverResolves();
  }
  if (error.code === 'PASSWORD_CHANGE_REQUIRED') {
    location.assign('/change-password');
    return neverResolves();
  }
  throw new ApiError(res.status, error);
}

export const api = {
  get: (url, options) => request('GET', url, undefined, options),
  post: (url, body, options) => request('POST', url, body ?? {}, options),
  patch: (url, body, options) => request('PATCH', url, body ?? {}, options),
  put: (url, body, options) => request('PUT', url, body ?? {}, options),
  delete: (url, body, options) => request('DELETE', url, body ?? {}, options),
};
