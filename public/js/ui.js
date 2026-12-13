// Small helpers for building pages. Everything is made with createElement and
// textContent, never innerHTML, so text that comes from the server can never
// turn into markup.

// el('a', { href: '/x', class: 'link' }, 'Open')  or  el('p', { text: 'Hi' })
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'class') node.className = value;
    else if (name === 'text') node.textContent = value;
    else if (name.startsWith('on') && typeof value === 'function') {
      node.addEventListener(name.slice(2), value);
    } else node.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child !== undefined && child !== null && child !== false) node.append(child); // text stays text
  }
  return node;
}

export function clear(node) {
  node.replaceChildren();
}

// Returns the form's fields as { name: text }.
export function readForm(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export function clearFormErrors(form) {
  for (const box of form.querySelectorAll('.field-error')) {
    box.textContent = '';
    box.hidden = true;
  }
  for (const input of form.querySelectorAll('[aria-invalid]')) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
  const summary = form.querySelector('.form-error');
  if (summary) {
    summary.textContent = '';
    summary.hidden = true;
  }
}

// Puts each field's message under its input. Anything that does not belong to
// a field goes in the summary box at the top of the form.
export function showFormErrors(form, error) {
  clearFormErrors(form);
  const fields = error.fields ?? {};
  const general = [];
  let firstInvalid = null;

  for (const [name, message] of Object.entries(fields)) {
    const input = form.elements.namedItem(name);
    const box = input?.id ? form.querySelector(`#${CSS.escape(input.id)}-error`) : null;
    if (!input || !box) {
      general.push(message);
      continue;
    }
    box.textContent = message;
    box.hidden = false;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', box.id);
    firstInvalid ??= input;
  }

  const summary = form.querySelector('.form-error');
  if (summary) {
    summary.textContent = general.length > 0 ? general.join(' ') : error.message;
    summary.hidden = false;
  }
  (firstInvalid ?? summary)?.focus();
}

// Disables the button while the request runs, so a double click cannot send it twice.
export async function withBusy(button, task) {
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    return await task();
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

// Writes a message in the page's #status line, which screen readers read out.
export function announce(message, { error = false } = {}) {
  const line = document.getElementById('status');
  if (!line) return;
  line.textContent = message;
  line.dataset.kind = error ? 'error' : 'info';
  line.setAttribute('role', error ? 'alert' : 'status');
}
