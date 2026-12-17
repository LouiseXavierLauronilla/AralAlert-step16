// Fills in the top bar for signed-in pages: the menu for the person's role,
// their name, and Sign out. The header is written here once instead of being
// copied into every HTML file.

import { api } from './api.js';
import { el } from './ui.js';

const MENUS = {
  admin: [
    ['Dashboard', '/admin/dashboard'],
    ['Users', '/admin/users'],
    ['Model report', '/model-report'],
    ['Back-test', '/backtest'],
  ],
  adviser: [
    ['Dashboard', '/adviser/dashboard'],
    ['Import', '/adviser/import'],
    ['Model report', '/model-report'],
    ['Back-test', '/backtest'],
  ],
  student: [['My status', '/student/status']],
};

// Returns the signed-in user, or sends the browser to /login.
export async function initLayout() {
  const { user } = await api.get('/api/me');
  const bar = document.querySelector('#site-header .wrap');
  if (!bar) return user;

  // Someone with a temporary password gets no menu until they have changed it.
  const items = user.mustChangePassword
    ? []
    : [...(MENUS[user.role] ?? []), ['Change password', '/change-password']];

  const nav = el(
    'nav',
    { class: 'site-nav', 'aria-label': 'Main' },
    items.map(([label, href]) =>
      el('a', {
        href,
        'aria-current': href === location.pathname ? 'page' : undefined,
        text: label,
      }),
    ),
  );

  const signOut = el('button', {
    type: 'button',
    class: 'button button--quiet button--small',
    text: 'Sign out',
    onclick: async () => {
      try {
        await api.post('/api/auth/logout', {}, { redirectOn401: false });
      } finally {
        location.assign('/login');
      }
    },
  });

  bar.append(
    ...(items.length > 0 ? [nav] : []),
    el(
      'div',
      { class: 'user-bar' },
      el('span', { class: 'user-name', text: user.fullName }),
      signOut,
    ),
  );
  return user;
}
