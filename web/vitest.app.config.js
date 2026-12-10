import { defineConfig } from 'vitest/config';
import base from './vite.config.js';

// Kit suites stay in test:shared. Only tests in the lab's own source root run here.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['src/*.test.{js,jsx}'],
    exclude: ['node_modules/**', 'dist/**', '**/*.test.mjs'],
  },
});
