import { api, setCsrfToken } from '../api.js';
import { safeNextPath } from '../safe-next.js';
import { clearFormErrors, readForm, showFormErrors, withBusy } from '../ui.js';

const form = document.getElementById('login-form');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(form);
  try {
    await withBusy(form.querySelector('button[type="submit"]'), async () => {
      // A wrong password is a 401 here, which must not send the person back to /login.
      const reply = await api.post('/api/auth/login', readForm(form), { redirectOn401: false });
      setCsrfToken(reply.csrfToken);
      const next = new URLSearchParams(location.search).get('next');
      // Someone who must change their password goes there first, whatever "next" says.
      location.assign(reply.user.mustChangePassword ? reply.home : safeNextPath(next, reply.home));
    });
  } catch (error) {
    showFormErrors(form, error);
  }
});
