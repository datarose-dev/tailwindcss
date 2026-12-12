import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  getReleaseManifestPaths,
  readPreparedVersion,
  validatePreparedRelease,
} from '../scripts/release/prepared-version.mjs'

const manifest = { version: '4.3.6-datarose.3' }
const readFixture = async (path) => {
  if (path.endsWith('release-version.json')) return JSON.stringify({ version: manifest.version })
  return JSON.stringify({ version: manifest.version })
}

test('requires a valid prepared release marker', async () => {
  await assert.rejects(
    readPreparedVersion({
      readFileImpl: async () => {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      },
    }),
    /No prepared release marker/,
  )
  await assert.rejects(
    readPreparedVersion({ readFileImpl: async () => '{"version":"latest"}' }),
    /Invalid prepared version/,
  )
  await assert.rejects(
    readPreparedVersion({ readFileImpl: async () => '{not json' }),
    /Invalid release-version\.json/,
  )
  await assert.rejects(
    readPreparedVersion({
      readFileImpl: async () => '{"version":"999999999999999999999.0.0"}',
    }),
    /Invalid prepared version/,
  )
})

test('excludes root and intentionally skipped workspaces', () => {
  const workspacePaths = [
    '/repo',
    '/repo/playgrounds/vite',
    '/repo/integrations',
    '/repo/packages/internal-example-plugin',
    '/repo/packages/@tailwindcss-standalone',
    '/repo/packages/tailwindcss',
  ]
  const paths = getReleaseManifestPaths({
    rootDir: '/repo',
    execFileSyncImpl: () =>
      JSON.stringify(workspacePaths.map((workspace) => ({ path: workspace }))),
  })
  assert.deepEqual(paths, [
    'packages/@tailwindcss-standalone/package.json',
    'packages/tailwindcss/package.json',
  ])
})

test('validates matching committed versions and derives prerelease tag', async () => {
  assert.deepEqual(
    await validatePreparedRelease({
      readFileImpl: readFixture,
      manifestPaths: ['packages/a/package.json'],
    }),
    { version: manifest.version, npmTag: 'next' },
  )
})

test('rejects a manifest mismatch and derives stable tag', async () => {
  await assert.rejects(
    validatePreparedRelease({
      readFileImpl: async (path) =>
        path.endsWith('release-version.json') ? '{"version":"4.3.6"}' : '{"version":"4.3.5"}',
      manifestPaths: ['packages/a/package.json'],
    }),
    /Prepared version mismatch/,
  )
  await assert.rejects(
    validatePreparedRelease({
      version: manifest.version,
      readFileImpl: async () => JSON.stringify({ private: true, version: '0.0.0' }),
      manifestPaths: ['packages/@tailwindcss-standalone/package.json'],
    }),
    /Prepared version mismatch/,
  )
  assert.deepEqual(
    await validatePreparedRelease({
      version: '4.3.6',
      readFileImpl: async () => '{"version":"4.3.6"}',
      manifestPaths: ['packages/a/package.json'],
    }),
    { version: '4.3.6', npmTag: 'latest' },
  )
})
