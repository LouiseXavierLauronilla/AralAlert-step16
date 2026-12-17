// A small Vitest reporter that prints results the way the built-in Node.js test runner does:
// one line per test with a check mark and its time, then a short summary (tests, suites,
// pass, fail, cancelled, skipped, todo, duration_ms).
//
// Use it from vitest.config.js:  reporters: ['./tests/reporters/node-style.js']

import { performance } from 'node:perf_hooks';

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code, text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
const green = (text) => paint(32, text);
const red = (text) => paint(31, text);
const gray = (text) => paint(90, text);
const blue = (text) => paint(34, text);
const yellow = (text) => paint(33, text);

const write = (line = '') => process.stdout.write(`${line}\n`);

// "suite: test name", like the "low stock: ..." names in the Ximon tests.
function displayName(testCase) {
  const names = [];
  let parent = testCase.parent;
  while (parent && parent.type === 'suite') {
    names.unshift(parent.name);
    parent = parent.parent;
  }
  return names.length > 0 ? `${names.join(' ')}: ${testCase.name}` : testCase.name;
}

export default class NodeStyleReporter {
  constructor() {
    this.counts = { tests: 0, pass: 0, fail: 0, skipped: 0, todo: 0 };
    this.startedAt = performance.now();
  }

  onTestRunStart() {
    this.startedAt = performance.now();
  }

  onTestCaseResult(testCase) {
    const result = testCase.result();
    const ms = (testCase.diagnostic()?.duration ?? 0).toFixed(4);
    const name = displayName(testCase);
    this.counts.tests += 1;

    if (result.state === 'passed') {
      this.counts.pass += 1;
      write(`${green('✔')} ${name} ${gray(`(${ms}ms)`)}`);
    } else if (result.state === 'failed') {
      this.counts.fail += 1;
      write(`${red('✖')} ${name} ${gray(`(${ms}ms)`)}`);
      for (const error of result.errors ?? []) {
        const lines = String(error.message ?? error)
          .split('\n')
          .slice(0, 8);
        for (const line of lines) write(red(`    ${line}`));
      }
    } else if (testCase.options?.mode === 'todo') {
      this.counts.todo += 1;
      write(`${gray('﹣')} ${name} ${gray('# TODO')}`);
    } else {
      this.counts.skipped += 1;
      write(`${gray('﹣')} ${name} ${gray('# SKIP')}`);
    }
  }

  onTestRunEnd(testModules, unhandledErrors, reason) {
    let suites = 0;
    const seenErrors = new Set();
    for (const testModule of testModules) {
      suites += [...testModule.children.allSuites()].length;

      for (const error of testModule.errors?.() ?? []) {
        if (seenErrors.has(error)) continue;
        seenErrors.add(error);
        this.counts.fail += 1;
        write(`${red('✖')} ${testModule.relativeModuleId ?? testModule.moduleId ?? 'test module'}`);
        for (const line of String(error.message ?? error)
          .split('\n')
          .slice(0, 8)) {
          write(red(`    ${line}`));
        }
      }

      for (const suite of testModule.children.allSuites()) {
        for (const error of suite.errors?.() ?? []) {
          if (seenErrors.has(error)) continue;
          seenErrors.add(error);
          this.counts.fail += 1;
          write(`${red('✖')} ${suite.fullName ?? suite.name ?? 'test suite'}`);
          for (const line of String(error.message ?? error)
            .split('\n')
            .slice(0, 8)) {
            write(red(`    ${line}`));
          }
        }
      }
    }
    const cancelled = reason === 'interrupted' ? 1 : 0;
    const failed = this.counts.fail > 0 || unhandledErrors.length > 0;
    const info = blue('ℹ');
    const fail = failed ? red(this.counts.fail) : this.counts.fail;

    for (const error of unhandledErrors) {
      write(red(`✖ unhandled error: ${error.message ?? error}`));
    }
    if (this.counts.skipped > 0) {
      write(
        yellow(
          `⚠ ${this.counts.skipped} tests were skipped. If you expected the database tests to run, check TEST_DATABASE_URL.`,
        ),
      );
    }
    write(`${info} tests ${this.counts.tests}`);
    write(`${info} suites ${suites}`);
    write(`${info} pass ${this.counts.pass}`);
    write(`${info} fail ${fail}`);
    write(`${info} cancelled ${cancelled}`);
    write(`${info} skipped ${this.counts.skipped}`);
    write(`${info} todo ${this.counts.todo}`);
    write(`${info} duration_ms ${(performance.now() - this.startedAt).toFixed(4)}`);

    if (failed) process.exitCode = 1;
  }
}
