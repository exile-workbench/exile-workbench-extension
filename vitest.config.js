// The extension's unit tests, under the rules Exile Workbench runs them with: loopback only, no child process left, an assertion in each test.
import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

const PAGES = Object.freeze([
  'apps/browser-ext/**/*.content.test.ts',
  'apps/browser-ext/src/pages/**/*.test.ts',
]);
const BUILT = Object.freeze(['**/node_modules/**', '**/.output/**']);

export default defineConfig({
  test: {
    globalSetup: ['packages/config/testing/run-id.ts'],
    setupFiles: [
      'packages/config/testing/network-guard.ts',
      'packages/config/testing/children.ts',
      'packages/config/testing/unit-layer-guard.ts',
    ],
    expect: { requireAssertions: true },
    projects: [
      {
        extends: true,
        plugins: [WxtVitest({ root: 'apps/browser-ext' })],
        test: {
          name: 'browser-ext',
          include: ['apps/browser-ext/**/*.test.ts'],
          exclude: [...BUILT, ...PAGES],
        },
      },
      {
        extends: true,
        plugins: [WxtVitest({ root: 'apps/browser-ext' })],
        test: {
          name: 'browser-ext-dom',
          include: [...PAGES],
          exclude: [...BUILT],
          environment: 'happy-dom',
        },
      },
    ],
  },
});
