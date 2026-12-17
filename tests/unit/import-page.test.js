import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../../src/paths.js';

const read = (file) => readFileSync(path.join(ROOT_DIR, file), 'utf8');
const page = read('public/adviser/import.html');
const script = read('public/js/pages/adviser-import.js');

describe('the Import page subject', () => {
  it('shows the subject as fixed text, not a dropdown', () => {
    expect(page).not.toMatch(/<select[^>]*id="subjectCode"/);
    expect(page).toMatch(/id="subject-name"[^>]*readonly/);
    expect(script).not.toContain('subjectInput.replaceChildren');
  });

  it('still sends the subject code to the server, from a hidden field', () => {
    expect(page).toMatch(/<input id="subjectCode" name="subjectCode" type="hidden"/);
    expect(script).toContain('subjectCode: subjectInput.value');
    expect(script).toContain('subjectInput.value = subject.code');
  });
});
