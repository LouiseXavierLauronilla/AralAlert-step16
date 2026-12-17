import { afterEach, describe, expect, it, vi } from 'vitest';
import NodeStyleReporter from '../reporters/node-style.js';

describe('NodeStyleReporter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prints suite errors and counts them as failures', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const suiteError = { message: 'password authentication failed' };
    const suite = {
      name: 'database',
      fullName: 'database',
      errors: () => [suiteError],
    };
    const module = {
      moduleId: 'tests/integration/db.test.js',
      relativeModuleId: 'tests/integration/db.test.js',
      errors: () => [],
      children: { allSuites: () => [suite][Symbol.iterator]() },
    };
    const reporter = new NodeStyleReporter();

    reporter.onTestRunEnd([module], [], 'passed');

    const output = write.mock.calls.flat().join('');
    expect(output).toContain('✖ database');
    expect(output).toContain('password authentication failed');
    expect(output).toContain('ℹ fail 1');
    expect(process.exitCode).toBe(1);
    process.exitCode = undefined;
  });

  it('warns when tests are skipped', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const reporter = new NodeStyleReporter();

    reporter.onTestCaseResult({
      result: () => ({ state: 'skipped' }),
      diagnostic: () => ({ duration: 0 }),
      options: { mode: 'skip' },
      name: 'skipped test',
      parent: null,
    });
    reporter.onTestRunEnd(
      [
        {
          moduleId: 'test.js',
          relativeModuleId: 'test.js',
          errors: () => [],
          children: { allSuites: () => [] },
        },
      ],
      [],
      'passed',
    );

    const output = write.mock.calls.flat().join('');
    expect(output).toContain('⚠ 1 tests were skipped');
    expect(output).toContain('check TEST_DATABASE_URL');
    expect(output).toContain('ℹ skipped 1');
  });
});
