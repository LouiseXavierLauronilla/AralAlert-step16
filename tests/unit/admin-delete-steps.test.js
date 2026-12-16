import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deletePlan } from '../../public/js/pages/admin-delete.js';
import { ROOT_DIR } from '../../src/paths.js';

const adviserWithClasses = { role: 'adviser', classRecords: 3, students: 90 };

describe('deletePlan: how many confirmations the admin sees', () => {
  it('asks twice for an adviser who has class records, and the second shows the real numbers', () => {
    const { steps, body } = deletePlan(adviserWithClasses, 'Ana Reyes');
    expect(steps).toHaveLength(2);
    expect(steps[0].message).toContain(
      'Do you want to delete this adviser even if they have a class record?',
    );
    expect(steps[0].message).toMatch(/Deactivate keeps/);
    expect(steps[1].message).toBe(
      'This will also delete 3 class records and 90 students, with all their scores and follow-up notes. This cannot be undone.',
    );
    expect(body).toEqual({ confirm: true, confirmClassRecords: true });
  });

  it('uses the singular for one class record and one student', () => {
    const { steps } = deletePlan({ role: 'adviser', classRecords: 1, students: 1 }, 'Ana');
    expect(steps[1].message).toContain('1 class record and 1 student,');
  });

  it('asks once for an adviser without class records', () => {
    const { steps, body } = deletePlan({ role: 'adviser', classRecords: 0, students: 0 }, 'Ana');
    expect(steps).toHaveLength(1);
    expect(steps[0].message).toContain('Do you want to delete this adviser?');
    expect(body).toEqual({ confirm: true });
  });

  it('asks once for a student account and says the class row stays', () => {
    const { steps, body } = deletePlan({ role: 'student', classRecords: 0, students: 0 }, 'Juan');
    expect(steps).toHaveLength(1);
    expect(steps[0].message).toContain('Do you want to delete this student?');
    expect(steps[0].message).toMatch(/stays on the adviser's class list/);
    expect(body).toEqual({ confirm: true });
  });

  it('asks once for another administrator', () => {
    const { steps } = deletePlan({ role: 'admin', classRecords: 0, students: 0 }, 'Admin 2');
    expect(steps).toHaveLength(1);
    expect(steps[0].message).toContain('Do you want to delete this administrator?');
  });

  it('names the person in every title and marks the last button as the destructive one', () => {
    const { steps } = deletePlan(adviserWithClasses, 'Ana Reyes');
    for (const step of steps) expect(step.title).toContain('Ana Reyes');
    expect(steps.map((s) => s.danger)).toEqual([false, true]);
  });
});

describe('the Users page', () => {
  const script = readFileSync(path.join(ROOT_DIR, 'public/js/pages/admin-users.js'), 'utf8');

  it('checks the delete first, sends the confirmations, and hides Delete on your own row', () => {
    expect(script).toContain('/delete-check');
    expect(script).toContain('deletePlan(');
    expect(script).toMatch(/api\.delete\(`\/api\/admin\/users\/\$\{user\.id\}`, body\)/);
    expect(script).toMatch(/if \(!isMe\) \{[\s\S]*actionButton\('Delete'/);
    expect(script).not.toMatch(/\binnerHTML\s*=/);
  });
});
