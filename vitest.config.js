import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      exclude: ['src/server.js', 'src/db.js'],
      reporter: ['text-summary', 'text'],
      // Plan Section 12: 70% overall, 90% for the AI code (services join in Phase 2).
      thresholds: {
        lines: 70,
        statements: 70,
        'src/ml/**': { lines: 90, statements: 90, functions: 90, branches: 80 },
      },
    },
  },
});
