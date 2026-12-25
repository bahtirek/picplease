// Only the build-script tests (scripts/). Tests under src/ run with `ng test` (angular.json).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['scripts/**/*.test.ts'],
    environment: 'node',
  },
});
