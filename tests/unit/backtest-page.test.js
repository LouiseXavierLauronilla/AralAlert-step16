import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../../src/paths.js';

const read = (file) => readFileSync(path.join(ROOT_DIR, file), 'utf8');
const page = read('public/backtest.html');
const script = read('public/js/pages/backtest.js');
const layout = read('public/js/layout.js');

describe('the Back-test page', () => {
  it('sends the file to the back-test API and builds the results without innerHTML', () => {
    expect(page).toContain('/js/pages/backtest.js');
    expect(script).toContain("api.post('/api/model/backtest'");
    expect(script).not.toMatch(/\binnerHTML\s*=/);
  });

  it('shows the matrix, the scores and a self-check, and says nothing is saved', () => {
    expect(script).toContain('Confusion matrix');
    expect(script).toContain('At-Risk students caught');
    expect(script).toContain('verifyMetrics');
    expect(script).toContain('Nothing from this file was saved');
    expect(page).toContain('never saved');
  });

  it('is in the menu for advisers and admins only', () => {
    expect(layout.match(/\['Back-test', '\/backtest'\]/g)).toHaveLength(2);
    expect(layout.match(/student: \[(.*)\]/)[1]).not.toContain('backtest');
  });
});
