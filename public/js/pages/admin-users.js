// Admin > Users: list, search, create, edit, deactivate, reset password, delete.

import { api } from '../api.js';
import { initLayout } from '../layout.js';
import { deletePlan } from './admin-delete.js';
import { announce, clear, clearFormErrors, el, readForm, showFormErrors, withBusy } from '../ui.js';

const ROLE_LABELS = { admin: 'Admin', adviser: 'Adviser', student: 'Student' };
const dateFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
const SEARCH_DELAY_MS = 250;
const PREVIEW_DELAY_MS = 500;

const me = await initLayout();

const byId = (id) => document.getElementById(id);
const listArea = byId('list-area');
const searchInput = byId('q');
const roleFilter = byId('role-filter');

const userDialog = byId('user-dialog');
const userForm = byId('user-form');
const userSave = byId('user-save');

const roleSelect = byId('user-role');
const nameInput = byId('fullName');
const numberInput = byId('studentNo');
const preview = byId('student-preview');
const confirmDialog = byId('confirm-dialog');
const passwordDialog = byId('password-dialog');

let editing = null; // the user being edited, or null when creating
let latestLoad = 0; // lets a slow older search be ignored when a newer one finished

// ---- list ----------------------------------------------------------------

async function loadUsers() {
  const thisLoad = ++latestLoad;
  const params = new URLSearchParams();
  if (searchInput.value.trim()) params.set('q', searchInput.value.trim());
  if (roleFilter.value) params.set('role', roleFilter.value);

  try {
    const { users } = await api.get(`/api/admin/users?${params}`);
    if (thisLoad === latestLoad) renderUsers(users);
  } catch (error) {
    if (thisLoad !== latestLoad) return;
    clear(listArea);
    listArea.append(
      el(
        'div',
        { class: 'empty-state' },
        el('p', { text: `The user list could not be loaded. ${error.message}` }),
        el('button', { type: 'button', class: 'button', text: 'Try again', onclick: loadUsers }),
      ),
    );
  }
}

function filtersAreOn() {
  return Boolean(searchInput.value.trim() || roleFilter.value);
}

function emptyState() {
  if (filtersAreOn()) {
    return el(
      'div',
      { class: 'empty-state' },
      el('p', { text: 'No users match these filters.' }),
      el('button', {
        type: 'button',
        class: 'button button--quiet',
        text: 'Clear filters',
        onclick: () => {
          searchInput.value = '';
          roleFilter.value = '';
          loadUsers();
        },
      }),
    );
  }
  return el(
    'div',
    { class: 'empty-state' },
    el('p', { text: 'There are no users yet.' }),
    el('button', {
      type: 'button',
      class: 'button',
      text: 'New user',
      onclick: () => openUserDialog(null),
    }),
  );
}

function actionButton(label, person, onclick, extraClass = '') {
  return el('button', {
    type: 'button',
    class: `button button--quiet button--small ${extraClass}`.trim(),
    'aria-label': `${label} ${person}`,
    text: label,
    onclick,
  });
}

function linkedText({ role, linkedStudent }) {
  if (role !== 'student') return '–';
  if (!linkedStudent) return el('span', { class: 'badge badge--off', text: 'Not linked' });
  const { studentNo, sectionCode } = linkedStudent;
  return sectionCode ? `${studentNo} · ${sectionCode}` : studentNo;
}

function userRow(user) {
  const isMe = user.id === me.id;
  const actions = [actionButton('Edit', user.fullName, () => openUserDialog(user))];
  if (!isMe) {
    actions.push(
      actionButton(user.isActive ? 'Deactivate' : 'Reactivate', user.fullName, () =>
        toggleActive(user),
      ),
      actionButton('Reset password', user.fullName, () => resetPassword(user)),
      actionButton('Delete', user.fullName, () => deleteUser(user), 'button--danger'),
    );
  }

  return el(
    'tr',
    {},
    el(
      'td',
      { class: 'cell-name' },
      el('span', { text: user.fullName }),
      isMe && el('span', { class: 'cell-sub', text: ' (you)' }),
      el('div', { class: 'cell-sub', text: user.email }),
    ),
    el('td', { 'data-label': 'Role', text: ROLE_LABELS[user.role] ?? user.role }),
    el('td', { 'data-label': 'Student' }, linkedText(user)),
    el(
      'td',
      { 'data-label': 'Status' },
      el('span', {
        class: user.isActive ? 'badge' : 'badge badge--off',
        text: user.isActive ? 'Active' : 'Inactive',
      }),
      user.mustChangePassword && el('div', { class: 'cell-sub', text: 'Has a temporary password' }),
    ),
    el('td', {
      'data-label': 'Last sign-in',
      text: user.lastLoginAt ? dateFormat.format(new Date(user.lastLoginAt)) : 'Never',
    }),
    el('td', { 'data-label': 'Actions' }, el('div', { class: 'row-actions' }, actions)),
  );
}

function renderUsers(users) {
  clear(listArea);
  if (users.length === 0) {
    listArea.append(emptyState());
    return;
  }
  listArea.append(
    el(
      'table',
      { class: 'data-table' },
      el('caption', { class: 'visually-hidden', text: `${users.length} users` }),
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          ['Name', 'Role', 'Linked student', 'Status', 'Last sign-in', 'Actions'].map((title) =>
            el('th', { scope: 'col', text: title }),
          ),
        ),
      ),
      el('tbody', {}, users.map(userRow)),
    ),
  );
}

// ---- student number ------------------------------------------------------

let previewTimer;
let latestLookup = 0; // lets a slow older lookup be ignored
let filledFromRecord = false;

// Takes back a name a preview filled in, once that preview no longer applies.
function restoreName() {
  if (!filledFromRecord) return;
  nameInput.value = editing?.fullName ?? '';
  filledFromRecord = false;
}

function showNumberError(message) {
  const box = byId('studentNo-error');
  box.textContent = message;
  box.hidden = !message;
  if (message) {
    numberInput.setAttribute('aria-invalid', 'true');
    numberInput.setAttribute('aria-describedby', box.id);
  } else {
    numberInput.removeAttribute('aria-invalid');
    numberInput.removeAttribute('aria-describedby');
  }
}

// A student's name comes from the class list, so it cannot be typed. An older
// account with no link yet keeps an editable name until a number is found.
function lockName(locked) {
  nameInput.readOnly = locked;
  byId('fullName-hint').hidden = !locked;
}

const nameIsFixed = () => !editing || Boolean(editing.linkedStudent);

function showStudentFields() {
  const isStudent = roleSelect.value === 'student';
  byId('student-fields').hidden = !isStudent;
  numberInput.disabled = !isStudent; // a disabled field is not sent
  lockName(isStudent && nameIsFixed());
}

async function lookUpStudent() {
  const thisLookup = ++latestLookup;
  const typed = numberInput.value.trim();
  preview.textContent = '';
  showNumberError('');
  if (!typed) return;

  const params = new URLSearchParams({ studentNo: typed });
  if (editing) params.set('userId', editing.id);
  try {
    const { student } = await api.get(`/api/admin/students/lookup?${params}`);
    if (thisLookup !== latestLookup) return;
    preview.textContent = [student.fullName, student.sectionCode].filter(Boolean).join(' · ');
    nameInput.value = student.fullName;
    filledFromRecord = true;
    lockName(true);
  } catch (error) {
    if (thisLookup !== latestLookup) return;
    showNumberError(error.fields?.studentNo ?? error.message);
  }
}

numberInput.addEventListener('input', () => {
  latestLookup++; // whatever is on its way belongs to the old text
  preview.textContent = '';
  showNumberError('');
  restoreName();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(lookUpStudent, PREVIEW_DELAY_MS);
});

roleSelect.addEventListener('change', () => {
  restoreName();
  // A new student account has no typed name: it comes from the class list.
  if (!editing && roleSelect.value === 'student') nameInput.value = '';
  preview.textContent = '';
  showStudentFields();
  if (roleSelect.value === 'student' && numberInput.value.trim()) lookUpStudent();
});

// ---- create and edit -----------------------------------------------------

function openUserDialog(user) {
  editing = user;
  clearFormErrors(userForm);
  userForm.reset();
  const isMe = user?.id === me.id;

  byId('user-dialog-title').textContent = user ? 'Edit user' : 'New user';
  byId('fullName').value = user?.fullName ?? '';
  byId('user-email').value = user?.email ?? '';
  byId('user-role').value = user?.role ?? 'adviser';
  byId('user-role').disabled = isMe; // an admin cannot demote themselves
  clearTimeout(previewTimer);
  latestLookup++;
  filledFromRecord = false;
  preview.textContent = '';
  numberInput.value = user?.linkedStudent?.studentNo ?? '';
  showStudentFields();
  byId('user-form-hint').textContent = user
    ? isMe
      ? 'You cannot change your own role.'
      : ''
    : 'The system makes a temporary password. You will see it once, after you save.';
  userSave.textContent = user ? 'Save changes' : 'Create user';
  userDialog.showModal();
  if (user?.linkedStudent) lookUpStudent();
}

byId('new-user').addEventListener('click', () => openUserDialog(null));
byId('user-cancel').addEventListener('click', () => userDialog.close());

userForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(userForm);
  const values = readForm(userForm); // a disabled role select is left out, which is what we want

  try {
    await withBusy(userSave, async () => {
      if (editing) {
        await api.patch(`/api/admin/users/${editing.id}`, values);
        userDialog.close();
        announce('Changes saved.');
      } else {
        const reply = await api.post('/api/admin/users', values);
        userDialog.close();
        announce(`Created the account for ${reply.user.fullName}.`);
        showTemporaryPassword(reply.user, reply.temporaryPassword);
      }
      await loadUsers();
    });
  } catch (error) {
    showFormErrors(userForm, error);
  }
});

// ---- deactivate, reactivate, reset ---------------------------------------

// Resolves true when the admin confirms, false on Cancel or Esc.
function confirmAction({ title, message, yesLabel, danger = false }) {
  return new Promise((resolve) => {
    byId('confirm-title').textContent = title;
    byId('confirm-message').textContent = message;
    byId('confirm-yes').textContent = yesLabel;
    byId('confirm-yes').classList.toggle('button--danger-fill', danger);
    let answer = false;
    confirmDialog.addEventListener('close', () => resolve(answer), { once: true });
    byId('confirm-yes').onclick = () => {
      answer = true;
      confirmDialog.close();
    };
    byId('confirm-no').onclick = () => confirmDialog.close();
    confirmDialog.showModal();
  });
}

async function toggleActive(user) {
  const turningOff = user.isActive;
  const confirmed = await confirmAction({
    title: turningOff ? `Deactivate ${user.fullName}?` : `Reactivate ${user.fullName}?`,
    message: turningOff
      ? 'They are signed out at once and cannot sign in until you reactivate the account. Their records stay.'
      : 'They will be able to sign in again with their current password.',
    yesLabel: turningOff ? 'Deactivate' : 'Reactivate',
  });
  if (!confirmed) return;
  try {
    await api.patch(`/api/admin/users/${user.id}`, { isActive: !turningOff });
    announce(
      turningOff ? `${user.fullName} was deactivated.` : `${user.fullName} was reactivated.`,
    );
    await loadUsers();
  } catch (error) {
    announce(error.message, { error: true });
  }
}

async function resetPassword(user) {
  const confirmed = await confirmAction({
    title: `Reset the password for ${user.fullName}?`,
    message:
      'Their current password stops working and they are signed out on every device. You will get a temporary password to give them.',
    yesLabel: 'Reset password',
  });
  if (!confirmed) return;
  try {
    const reply = await api.patch(`/api/admin/users/${user.id}`, { resetPassword: true });
    announce(`The password for ${user.fullName} was reset.`);
    showTemporaryPassword(user, reply.temporaryPassword);
    await loadUsers();
  } catch (error) {
    announce(error.message, { error: true });
  }
}

// ---- delete ----------------------------------------------------------------

// One or two confirmations, as the server will require, then the delete itself.
async function deleteUser(user) {
  try {
    const check = await api.get(`/api/admin/users/${user.id}/delete-check`);
    const { steps, body } = deletePlan(check, user.fullName);
    for (const step of steps) {
      if (!(await confirmAction(step))) return;
    }
    await api.delete(`/api/admin/users/${user.id}`, body);
    announce(`${user.fullName} was deleted.`);
    await loadUsers();
  } catch (error) {
    announce(error.message, { error: true });
    await loadUsers(); // the list may have changed under the admin
  }
}

// ---- temporary password --------------------------------------------------

function showTemporaryPassword(user, password) {
  byId('password-intro').textContent = `Temporary password for ${user.fullName} (${user.email}):`;
  byId('password-value').textContent = password;
  byId('copy-status').textContent = '';

  byId('password-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(password);
      byId('copy-status').textContent = 'Copied.';
    } catch {
      byId('copy-status').textContent = 'Could not copy. Select the password and copy it yourself.';
    }
  };
  byId('password-done').onclick = () => passwordDialog.close();
  // Do not leave the password sitting in the page after the dialog is closed.
  passwordDialog.addEventListener(
    'close',
    () => {
      byId('password-value').textContent = '';
    },
    { once: true },
  );
  passwordDialog.showModal();
}

// ---- search and filter ---------------------------------------------------

let searchTimer;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadUsers, SEARCH_DELAY_MS);
});
roleFilter.addEventListener('change', loadUsers);

// The dashboard links here with ?role=student. A value that is not one of the roles is ignored.
const roleFromLink = new URLSearchParams(window.location.search).get('role');
if (roleFromLink && roleFilter.querySelector(`option[value="${CSS.escape(roleFromLink)}"]`)) {
  roleFilter.value = roleFromLink;
}

listArea.append(el('p', { class: 'empty-state', text: 'Loading users…' }));
await loadUsers();
