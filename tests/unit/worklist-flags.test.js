import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../../src/paths.js';
import { isBorderline, movedDirection } from '../../src/routes/api/adviser/worklist.js';

const worklistScript = readFileSync(
  path.join(ROOT_DIR, 'public/js/pages/adviser-worklist.js'),
  'utf8',
);

describe('movedDirection', () => {
  it('detects better, worse, same and none', () => {
    expect(movedDirection('Average', 'At-Risk')).toBe('better');
    expect(movedDirection('Excellent', 'Good')).toBe('better');
    expect(movedDirection('Average', 'Good')).toBe('worse');
    expect(movedDirection('At-Risk', 'Average')).toBe('worse');
    expect(movedDirection('Good', 'Good')).toBe('same');
    expect(movedDirection('Good', null)).toBe('none');
    expect(movedDirection(null, null)).toBe('none');
  });
});

describe('isBorderline', () => {
  it('is true when the top two shares are within 0.10 and false at 0.11', () => {
    expect(isBorderline({ Excellent: 0, Good: 0, Average: 0.45, 'At-Risk': 0.55 })).toBe(true);
    expect(isBorderline({ Excellent: 0, Good: 0.2, Average: 0.35, 'At-Risk': 0.45 })).toBe(true);
    expect(isBorderline({ Excellent: 0, Good: 0, Average: 0.445, 'At-Risk': 0.555 })).toBe(false);
    expect(isBorderline(null)).toBe(false);
  });
});

describe('adviser worklist page', () => {
  it('renders moved arrow labels and Borderline tag without innerHTML', () => {
    expect(worklistScript).not.toMatch(/\binnerHTML\s*=/);
    expect(worklistScript).toContain('↑ Improved');
    expect(worklistScript).toContain('↓ Worse');
    expect(worklistScript).toContain('Borderline');
  });
});
