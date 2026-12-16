import { defineConfig } from 'vitest/config';

// Local settings (such as TEST_DATABASE_URL) live in .env, which Node can read directly.
try {
  process.loadEnvFile('.env');
} catch {
  // No .env file: fine, CI and the placeholders below cover it.
}

const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    // One line per test and a short summary, like the Node.js test runner.
    reporters: ['./tests/reporters/node-style.js'],
    testTimeout: 30000,
    // Database tests share one test schema, so test files run one after another.
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      exclude: ['src/server.js'],
      reporter: ['text-summary'],
      // Plan Section 12: 70% overall, 90% for the AI code and the services. The overall
      // and services targets only apply when the database tests ran; without
      // TEST_DATABASE_URL they are skipped.
      thresholds: {
        ...(hasTestDb
          ? {
              lines: 70,
              statements: 70,
              'src/services/**': { lines: 90, statements: 90, functions: 90 },
            }
          : {}),
        'src/ml/**': { lines: 90, statements: 90, functions: 90, branches: 80 },
      },
    },
  },
});
