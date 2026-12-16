import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../../src/paths.js';

const page = readFileSync(path.join(ROOT_DIR, 'public/student/status.html'), 'utf8');
const script = readFileSync(path.join(ROOT_DIR, 'public/js/pages/student-status.js'), 'utf8');

describe('the My status page', () => {
  it('loads only the student status API and builds the sections in 4.1 without innerHTML', () => {
    expect(page).toContain('/js/pages/student-status.js');
    expect(script).toContain("api.get('/api/student/status')");
    expect(script).not.toMatch(/\binnerHTML\s*=/);
    expect(script).toContain('Where you stand');
    expect(script).toContain('Why this estimate');
    expect(script).toContain('What to work on');
    expect(script).toContain('Your numbers');
    expect(script).toContain('Not in yet');
    expect(script).not.toMatch(/likely to fail/i);
    expect(script).not.toContain('probabilities');
  });
});
