import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

// Extension tests import real backend modules, which use Deno-style `npm:`
// specifiers; the alias bridges them to the backend's installed zod.
export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
  },
  resolve: {
    alias: {
      'npm:zod': path.resolve(repoRoot, 'backend/node_modules/zod'),
    },
  },
});
