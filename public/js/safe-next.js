// Decides where to go after signing in. The address comes from the URL
// (/login?next=...), so anyone can put anything there; only a plain page on
// this same site is allowed, otherwise a phishing link could send people to
// another website right after they typed their password.

const MAX_LENGTH = 200;
const PLACEHOLDER_ORIGIN = 'http://placeholder.invalid';

// Browsers delete tabs and newlines inside addresses and treat \ like /, so
// "/\t/evil.example" would turn into "//evil.example". Refuse all of them.
function hasHiddenCharacters(text) {
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code <= 0x1f || code === 0x7f || char === '\\') return true;
  }
  return false;
}

export function safeNextPath(value, fallback) {
  if (typeof value !== 'string') return fallback;
  if (value.length === 0 || value.length > MAX_LENGTH) return fallback;
  if (!value.startsWith('/') || value.startsWith('//')) return fallback;
  if (hasHiddenCharacters(value)) return fallback;

  let url;
  try {
    url = new URL(value, PLACEHOLDER_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== PLACEHOLDER_ORIGIN) return fallback;
  if (url.pathname === '/login' || url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return fallback;
  }
  return value;
}
