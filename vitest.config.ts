import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so unit tests do not load the PWA/React build plugins.
export default defineConfig({
  test: {
    include: ['tests/core/**/*.test.ts'],
    environment: 'node',
  },
});
