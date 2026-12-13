import { describe, expect, it } from 'vitest';
import { safeNextPath } from '../../public/js/safe-next.js';

const HOME = '/adviser/dashboard';

describe('safeNextPath', () => {
  it('keeps a page on this site', () => {
    expect(safeNextPath('/admin/users', HOME)).toBe('/admin/users');
  });

  it('keeps a query string on a page of this site', () => {
    expect(safeNextPath('/adviser/section?id=12', HOME)).toBe('/adviser/section?id=12');
  });

  it.each([null, undefined, '', '   ', 42, {}])(
    'falls back when there is no usable value (%s)',
    (value) => {
      expect(safeNextPath(value, HOME)).toBe(HOME);
    },
  );

  it.each([
    ['another site', 'https://evil.example/phish'],
    ['a protocol-relative address', '//evil.example'],
    ['a protocol-relative address with a backslash', '/\\evil.example'],
    ['a backslash start', '\\\\evil.example'],
    ['a script address', 'javascript:alert(1)'],
    ['a data address', 'data:text/html,hi'],
    ['a relative path', 'admin/users'],
    ['a tab that browsers delete', '/\t/evil.example'],
    ['a newline that browsers delete', '/\n/evil.example'],
    ['an encoded newline in the middle', '/ok\r\nSet-Cookie: x=1'],
  ])('refuses %s', (name, value) => {
    expect(safeNextPath(value, HOME)).toBe(HOME);
  });

  it('refuses the login page itself, so signing in cannot loop', () => {
    expect(safeNextPath('/login', HOME)).toBe(HOME);
    expect(safeNextPath('/login?next=/admin/users', HOME)).toBe(HOME);
  });

  it('refuses JSON API addresses, which are not pages', () => {
    expect(safeNextPath('/api/me', HOME)).toBe(HOME);
  });

  it('refuses very long values', () => {
    expect(safeNextPath(`/${'a'.repeat(500)}`, HOME)).toBe(HOME);
  });
});
