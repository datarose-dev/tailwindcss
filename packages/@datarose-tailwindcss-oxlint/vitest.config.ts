import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'

process.env.OXLINT_TAILWINDCSS_CACHE_DIR ??= join(
  tmpdir(),
  `oxlint-tw-test-cache-${process.pid}-${Date.now().toString(36)}`,
)

export default defineConfig({
  test: {
    globals: true,
    globalSetup: './tests/global-setup.ts',
    env: { OXLINT_TAILWINDCSS_CACHE_DIR: process.env.OXLINT_TAILWINDCSS_CACHE_DIR },
    testTimeout: 60_000,
    hookTimeout: 60_000,
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
})
