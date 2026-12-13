import { api, setCsrfToken } from '../api.js';
import { initLayout } from '../layout.js';
import { clearFormErrors, readForm, showFormErrors, withBusy } from '../ui.js';

const form = document.getElementById('password-form');
const passwordInputs = [...form.querySelectorAll('input[type="password"]')];

document.getElementById('show-passwords').addEventListener('change', (event) => {
  for (const input of passwordInputs) input.type = event.target.checked ? 'text' : 'password';
});

const user = await initLayout();
if (user.mustChangePassword) {
  document.getElementById('page-title').textContent = 'Choose a new password';
  document.getElementById('page-lede').textContent =
    'You signed in with a temporary password. Replace it with your own before you continue.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(form);
  const { currentPassword, newPassword, confirmPassword } = readForm(form);

  if (newPassword !== confirmPassword) {
    showFormErrors(form, {
      message: 'Check the fields marked below.',
      fields: { confirmPassword: 'The two new passwords are not the same.' },
    });
    return;
  }

  try {
    await withBusy(form.querySelector('button[type="submit"]'), async () => {
      const reply = await api.post('/api/auth/change-password', { currentPassword, newPassword });
      setCsrfToken(reply.csrfToken);
      location.assign(reply.home);
    });
  } catch (error) {
    showFormErrors(form, error);
  }
});
