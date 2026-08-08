import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 20_000,
    include: ['apps/**/*.test.{ts,tsx}', 'packages/**/*.test.{ts,tsx}', 'tools/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      include: [
        'packages/domain/src/**/*.ts',
        'packages/classification/src/**/*.ts',
        'packages/reconciliation/src/**/*.ts',
        'packages/graph/src/**/*.ts',
      ],
      exclude: ['**/index.ts', '**/*.test.ts', '**/types.ts'],
      thresholds: {
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
      },
    },
  },
});
