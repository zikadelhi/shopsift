import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

// Verification tests import real modules from BOTH the backend (Deno-style
// `npm:` specifiers) and the extension (`wxt/browser`). Aliases bridge them.
export default defineConfig({
  root: here,
  resolve: {
    alias: {
      'npm:zod': path.resolve(repoRoot, 'backend/node_modules/zod'),
      'wxt/browser': path.resolve(here, 'mocks/wxt-browser.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['*.test.ts'],
  },
});